"""Local API for the GSM signal observatory."""

from datetime import date, datetime, timedelta
from functools import lru_cache
import argparse
import json
from pathlib import Path
import re
from threading import Lock
from urllib.parse import urlsplit

import duckdb
from flask import Flask, jsonify, request, send_file
from h3.api import basic_int as h3
from waitress import serve
from werkzeug.exceptions import RequestEntityTooLarge

from .archive_import import MAX_UPLOAD_BYTES, archive_revision, import_reports
from .prepare import DEFAULT_DB, ROOT

DOCUMENTS = ROOT.parent
WINDOW = '''e.start_ts < ? AND (e.end_ts > ? OR (e.seconds = 0 AND e.start_ts >= ?))'''
GPS = "e.segment IN ('GPS speed flag', 'Invalid endpoint')"


def rows(db, sql, parameters=()):
    cursor = db.execute(sql, list(parameters))
    names = [column[0] for column in cursor.description]
    return [dict(zip(names, (value.isoformat() if isinstance(value, (datetime, date)) else value for value in row)))
            for row in cursor.fetchall()]


def window(start_name='start', end_name='end'):
    start = datetime.fromisoformat(request.args[start_name])
    end = datetime.fromisoformat(request.args[end_name])
    if start.tzinfo or end.tzinfo or not timedelta(0) < end - start <= timedelta(days=1100):
        raise ValueError('Select a valid local date range of at most 1,100 days.')
    return start, end


def selector():
    cell = request.args.get('cell')
    if not cell:
        return '', '', []
    if not re.fullmatch(r'[a-f0-9]{15}', cell) or not h3.is_valid_cell(int(cell, 16)):
        raise ValueError('Invalid H3 cell.')
    cell = int(cell, 16)
    resolution = h3.get_resolution(cell)
    if not 3 <= resolution <= 8:
        raise ValueError('Unsupported H3 resolution.')
    return 'JOIN cells c USING (c8)', f' AND c.c{resolution} = ?', [cell]


def stats(db, start, end, context):
    join, constraint, params = context
    return rows(db, f'''
        SELECT count(*) AS count, count(*) FILTER (WHERE e.start_ts >= ?) AS starts,
            coalesce(sum(date_diff('second', greatest(e.start_ts, ?), least(e.end_ts, ?))), 0) AS seconds,
            count(*) FILTER (WHERE e.c8 IS NULL) AS unmapped,
            count(*) FILTER (WHERE {GPS}) AS gps_flags,
            count(*) FILTER (WHERE e.duration_flag) AS duration_flags
        FROM events e {join} WHERE {WINDOW}{constraint}
    ''', [start, start, end, end, start, start, *params])[0]


@lru_cache(maxsize=8192)
def geometry(cell):
    latitude, longitude = h3.cell_to_latlng(cell)
    return {'cell': f'{cell:x}', 'lat': latitude, 'lon': longitude, 'boundary': h3.cell_to_boundary(cell)}


def map_cells(db, start, end, resolution, bounds):
    bounding_sql = ''
    params = []
    if bounds:
        s, w, n, e = bounds
        if not (-90 <= s < n <= 90 and -180 <= w < e <= 180):
            raise ValueError('Invalid map bounds.')
        # Use the viewport to choose cells, then count all records in each cell.
        bounding_sql = f''' AND c.c{resolution} IN (
            SELECT v.c{resolution} FROM cells v
            WHERE v.cy BETWEEN ? AND ? AND v.cx BETWEEN ? AND ?
        )'''
        params = [s, n, w, e]
    return [{**geometry(item.pop('cell_id')), **item} for item in rows(db, f'''
        SELECT c.c{resolution} AS cell_id, count(*) AS count,
            sum(date_diff('second', greatest(e.start_ts, ?), least(e.end_ts, ?))) AS seconds,
            count(*) FILTER (WHERE {GPS}) AS gps_flags
        FROM events e JOIN cells c USING (c8)
        WHERE {WINDOW}{bounding_sql}
        GROUP BY 1 ORDER BY count DESC, cell_id LIMIT 1001
    ''', [start, end, end, start, start, *params])]


def timeline(db, start, end, context, bucket=None):
    join, constraint, params = context
    if bucket is None:
        hours = (end - start).total_seconds() / 3600
        bucket = 'hour' if hours <= 72 else 'day' if hours <= 24 * 110 else 'week'
    return bucket, rows(db, f'''
        WITH boundaries AS (
            SELECT {bucket}_bin AS stamp, greatest({bucket}_bin, ?::TIMESTAMP) AS begin,
                   least({bucket}_bin + INTERVAL 1 {bucket}, ?::TIMESTAMP) AS finish
            FROM generate_series(date_trunc('{bucket}', ?::TIMESTAMP), date_trunc('{bucket}', ?::TIMESTAMP - INTERVAL 1 MICROSECOND),
                     INTERVAL 1 {bucket}) AS grid({bucket}_bin)
        ), selected AS MATERIALIZED (
            SELECT e.start_ts >= ? AS starts, greatest(e.start_ts, ?) AS clipped_start,
                   least(e.end_ts, ?) AS clipped_end, date_trunc('{bucket}', clipped_start) AS first_bucket
            FROM events e {join} WHERE {WINDOW}{constraint}
        ), first_parts AS (
            SELECT first_bucket AS stamp, count(*) FILTER (WHERE starts) AS count,
                   sum(date_diff('second', clipped_start, least(clipped_end, first_bucket + INTERVAL 1 {bucket}))) AS seconds
            FROM selected GROUP BY 1
        ), later_parts AS (
            SELECT stamp, 0 AS count,
                   sum(date_diff('second', stamp, least(clipped_end, stamp + INTERVAL 1 {bucket}))) AS seconds
            FROM (SELECT first_bucket, clipped_end FROM selected WHERE clipped_end > first_bucket + INTERVAL 1 {bucket}) AS spanning,
                 unnest(generate_series(first_bucket + INTERVAL 1 {bucket},
                     date_trunc('{bucket}', clipped_end - INTERVAL 1 MICROSECOND), INTERVAL 1 {bucket})) AS extra(stamp)
            GROUP BY 1
        ), allocated AS (
            SELECT stamp, sum(count) AS count, sum(seconds) AS seconds
            FROM (SELECT * FROM first_parts UNION ALL SELECT * FROM later_parts) GROUP BY 1
        ), availability AS (
            SELECT b.stamp, count(a.day) AS covered_days, date_diff('day', b.begin::DATE,
                (b.finish - INTERVAL 1 MICROSECOND)::DATE) + 1 AS expected_days
            FROM boundaries b LEFT JOIN available a ON a.day BETWEEN b.begin::DATE AND (b.finish - INTERVAL 1 MICROSECOND)::DATE
            GROUP BY b.stamp, b.begin, b.finish
        )
        SELECT b.stamp, b.begin, b.finish, coalesce(x.count,0) AS count, coalesce(x.seconds,0) AS seconds, a.covered_days, a.expected_days
        FROM boundaries b JOIN availability a USING (stamp) LEFT JOIN allocated x USING (stamp) ORDER BY b.stamp
    ''', [start, end, start, end, start, start, end, end, start, start, *params])


def weekly_profile(db, start, end, context):
    join, constraint, params = context
    return rows(db, f'''
        WITH coverage AS (
            SELECT date_part('isodow', day) AS weekday, count(*) AS report_days
            FROM available WHERE day BETWEEN ?::DATE AND (?::TIMESTAMP - INTERVAL 1 MICROSECOND)::DATE
            GROUP BY 1
        ), incidents AS (
            SELECT date_part('isodow', e.start_ts) AS weekday, count(*) AS starts
            FROM events e {join} JOIN available a ON a.day = e.start_ts::DATE
            WHERE e.start_ts >= ? AND e.start_ts < ?{constraint} GROUP BY 1
        )
        SELECT i.weekday, coalesce(c.report_days, 0) AS report_days, coalesce(e.starts, 0) AS starts,
               coalesce(e.starts, 0) / nullif(c.report_days, 0) AS mean_starts
        FROM range(1, 8) AS i(weekday) LEFT JOIN coverage c USING (weekday)
        LEFT JOIN incidents e USING (weekday) ORDER BY i.weekday
    ''', [start, end, start, end, *params])


def create_app(db_path=DEFAULT_DB, forecast_path=None, *, enable_imports=False, documents=DOCUMENTS):
    application = Flask(__name__, static_folder=None)
    db_path = Path(db_path)
    forecast_path = Path(forecast_path) if forecast_path else db_path.with_suffix('.forecast.json')
    import_lock = Lock()

    def connect():
        if not db_path.is_file():
            raise FileNotFoundError('Local data is missing. Run the preparation command in README.md.')
        return duckdb.connect(str(db_path), read_only=not enable_imports, config={'threads': 4, 'memory_limit': '2GB'})

    @application.errorhandler(ValueError)
    @application.errorhandler(KeyError)
    def bad_input(error):
        return jsonify(error=str(error)), 400

    @application.errorhandler(FileNotFoundError)
    def missing_data(error):
        return jsonify(error=str(error)), 503

    @application.errorhandler(RequestEntityTooLarge)
    def upload_too_large(error):
        return jsonify(error='The upload exceeds the 32 MiB limit.'), 413

    @application.get('/methodology')
    def methodology():
        return send_file(documents / 'REPORT.md', mimetype='text/plain; charset=utf-8')

    @application.get('/run-guide')
    def run_guide():
        return send_file(documents / 'README.md', mimetype='text/plain; charset=utf-8')

    @application.get('/api/meta')
    def metadata():
        with connect() as db:
            metadata = read_metadata(db)
        return jsonify(metadata)

    def read_metadata(db):
        return {
            **rows(db, 'SELECT p.*, s.* FROM pipeline p, stats s')[0],
            'days': [day[0].isoformat() for day in db.execute('SELECT day FROM available ORDER BY day').fetchall()],
            'imports_enabled': enable_imports,
        }

    @application.post('/api/import/<action>')
    def update_archive(action):
        if not enable_imports or action not in {'verify', 'append'}:
            return jsonify(error='Dataset imports are disabled.'), 404
        local_hosts = {'127.0.0.1', 'localhost', '::1'}
        hosts = [request.host, request.headers.get('X-Forwarded-Host', request.host)]
        origin = request.headers.get('Origin')
        if (request.headers.get('X-Archive-Import') != '1'
                or request.headers.get('Sec-Fetch-Site') == 'cross-site'
                or any(urlsplit('//' + host).hostname not in local_hosts for host in hosts)
                or (origin and urlsplit(origin).hostname not in local_hosts)):
            return jsonify(error='Dataset imports are only available from the local dashboard.'), 403
        request.max_content_length = MAX_UPLOAD_BYTES + 1024 * 1024
        if not import_lock.acquire(blocking=False):
            return jsonify(error='An import is in progress. Try again when it finishes.'), 409
        try:
            upload = request.files.get('archive')
            if not upload:
                raise ValueError('Select a CSV, ZIP, or JSON report file.')
            append = action == 'append'
            report = import_reports(connect, upload, append=append)
            if append:
                with connect() as db:
                    return jsonify(preview=report, metadata=read_metadata(db))
            return jsonify(preview=report)
        finally:
            import_lock.release()

    @application.get('/api/summary')
    def summary():
        start, end = window()
        context = selector()
        with connect() as db:
            data = stats(db, start, end, context)
            data['weekly_profile'] = weekly_profile(db, start, end, context)
            data['covered_days'] = db.execute('SELECT count(*) FROM available WHERE day BETWEEN ?::DATE AND (?::TIMESTAMP - INTERVAL 1 MICROSECOND)::DATE', [start, end]).fetchone()[0]
            if 'compare_start' in request.args and 'compare_end' in request.args:
                before, after = window('compare_start', 'compare_end')
                data['comparison'] = stats(db, before, after, context)
                data['comparison']['covered_days'] = db.execute('SELECT count(*) FROM available WHERE day BETWEEN ?::DATE AND (?::TIMESTAMP - INTERVAL 1 MICROSECOND)::DATE', [before, after]).fetchone()[0]
        return jsonify(data)

    @application.get('/api/map')
    def spatial():
        start, end = window()
        resolution = int(request.args.get('resolution', 4))
        if not 3 <= resolution <= 8:
            raise ValueError('Map resolution must be from 3 to 8.')
        bounds = [float(x) for x in request.args['bounds'].split(',')] if 'bounds' in request.args else []
        if bounds and len(bounds) != 4:
            raise ValueError('Supply south, west, north and east map bounds.')
        with connect() as db:
            data = map_cells(db, start, end, resolution, bounds)
            before = []
            if 'compare_start' in request.args and 'compare_end' in request.args:
                cstart, cend = window('compare_start', 'compare_end')
                before = map_cells(db, cstart, cend, resolution, bounds)
        return jsonify(cells=data[:1000], limited=len(data) > 1000,
                       comparison=before[:1000], comparison_limited=len(before) > 1000)

    @application.get('/api/timeline')
    def series():
        start, end = window()
        context = selector()
        compare_window = window('compare_start', 'compare_end') if 'compare_start' in request.args and 'compare_end' in request.args else None
        longest_hours = max((end - start).total_seconds() / 3600,
                            (compare_window[1] - compare_window[0]).total_seconds() / 3600 if compare_window else 0)
        common_bucket = 'hour' if longest_hours <= 72 else 'day' if longest_hours <= 24 * 110 else 'week'
        with connect() as db:
            bucket, points = timeline(db, start, end, context, common_bucket)
            comparison_bucket = None
            before = []
            if compare_window:
                comparison_bucket, before = timeline(db, *compare_window, context, common_bucket)
        return jsonify(bucket=bucket, points=points, comparison_bucket=comparison_bucket, comparison=before)

    @application.get('/api/events')
    def events():
        start, end = window()
        join, constraint, params = selector()
        page = max(0, min(100_000, int(request.args.get('page', 0))))
        kind = request.args.get('kind', 'all')
        filters = {'all': '', 'gps': f' AND {GPS}', 'moving': " AND e.segment = 'Moving signal drop'",
                   'nearby': " AND e.segment = 'Nearby endpoints'", 'duration': ' AND e.duration_flag'}
        orders = {'longest': 'visible_seconds DESC, e.id', 'newest': 'e.start_ts DESC, e.id'}
        if kind not in filters or request.args.get('sort', 'longest') not in orders:
            raise ValueError('Invalid event filter or sort.')
        order = orders[request.args.get('sort', 'longest')]
        with connect() as db:
            result = rows(db, f'''
                SELECT e.id,e.start_ts,e.end_ts,e.seconds,e.reported_seconds,e.lat,e.lon,e.end_lat,e.end_lon,
                       e.km,e.segment,e.duration_flag,
                       date_diff('second', greatest(e.start_ts, ?), least(e.end_ts, ?)) AS visible_seconds
                FROM events e {join} WHERE {WINDOW}{constraint}{filters[kind]}
                ORDER BY {order} LIMIT 26 OFFSET ?
            ''', [start, end, end, start, start, *params, page * 25])
        return jsonify(events=result[:25], more=len(result) > 25)

    @application.get('/api/forecast')
    def forecast():
        if not forecast_path.exists():
            return jsonify(error='No trained model for this database. Run python -m backend.forecast to build it.'), 404
        result = json.loads(forecast_path.read_text(encoding='utf-8'))
        with connect() as db:
            if result.get('archive_revision') != archive_revision(db):
                return jsonify(error='The archive has changed. Run python -m backend.forecast to refresh forecasts.'), 409
        for field in ('predictions', 'anomalies'):
            result[field] = [{**geometry(int(item['cell'], 16)), **item} for item in result[field]]
        return jsonify(result)

    @application.after_request
    def local_headers(response):
        if request.path.startswith('/api/'):
            response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers.setdefault('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'")
        return response

    return application


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--db', type=Path, default=DEFAULT_DB)
    cli.add_argument('--forecast', type=Path)
    cli.add_argument('--port', type=int, default=8050)
    cli.add_argument('--enable-imports', action='store_true', help='Allow local CSV, ZIP, and JSON imports')
    args = cli.parse_args()
    serve(create_app(args.db, args.forecast, enable_imports=args.enable_imports),
          host='127.0.0.1', port=args.port, threads=4, max_request_body_size=MAX_UPLOAD_BYTES + 1024 * 1024)
