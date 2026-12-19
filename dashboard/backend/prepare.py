"""Build a local DuckDB database from the competition ZIP or extracted reports."""

from __future__ import annotations

import argparse
import csv
from datetime import date
from io import TextIOWrapper
from itertools import chain
from pathlib import Path
import re
from urllib.parse import unquote
from zipfile import ZipFile

import duckdb
from h3.api import basic_int as h3
import pyarrow as pa

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DB = ROOT / 'data' / 'gsm.duckdb'
FIELDS = {
    'description': 'EventDescription', 'start_date': 'EventStartDate', 'start_time': 'EventStartTime',
    'end_date': 'EventEndDate', 'end_time': 'EventEndTime', 'duration': 'TotalDuration',
    'location': 'StartLongLat', 'destination': 'EndLongLat',
}


def report_date(name):
    normalized = unquote(name).lower().replace('\\', '/')
    match = re.search(r'(?<!\d)(\d{2})[-_](\d{2})(?:[-_](20\d{2}))?\.csv$', normalized)
    folder = re.search(r'(20\d{2})/[^/]+$', normalized)
    if match and (match[3] or folder):
        try:
            return date(int(match[3] or folder[1]), int(match[2]), int(match[1]))
        except ValueError:
            return None
    return None


def batches(binary, *, strict=False):
    with TextIOWrapper(binary, encoding='utf-8-sig', errors='strict' if strict else 'replace', newline='') as text:
        header = text.readline()
        delimiter = ';' if header.count(';') > header.count(',') else ','
        reader = csv.DictReader(chain([header], text), delimiter=delimiter, strict=strict)
        missing = set(FIELDS.values()) - set(reader.fieldnames or [])
        if missing:
            raise ValueError(f'Missing CSV columns: {", ".join(sorted(missing))}')
        if strict and len(set(reader.fieldnames)) != len(reader.fieldnames):
            raise ValueError('CSV header contains duplicate columns.')
        columns = {key: [] for key in FIELDS}
        for row in reader:
            if strict and (None in row or any(value is None for value in row.values())):
                raise ValueError(f'Line {reader.line_num} does not match the CSV header.')
            for key, field in FIELDS.items():
                columns[key].append(row[field])
            if len(columns['description']) == 70_000:
                yield pa.table({k: pa.array(v, type=pa.string()) for k, v in columns.items()})
                columns = {key: [] for key in FIELDS}
        if columns['description']:
            yield pa.table({k: pa.array(v, type=pa.string()) for k, v in columns.items()})


def ingest(db, source, *, strict=False, source_name=None):
    def load(entries, open_file):
        for index, name in enumerate(entries, 1):
            label = source_name if source.suffix.lower() == '.csv' and source_name else str(name)
            day = report_date(label)
            if strict and day is None:
                raise ValueError(f'{Path(label).name}: include the report date in the filename (DD-MM-YYYY.csv).')
            if day:
                db.execute('INSERT INTO report_days VALUES (?)', [day])
            try:
                with open_file(name) as stream:
                    for batch in batches(stream, strict=strict):
                        db.register('incoming', batch)
                        db.execute('INSERT INTO raw SELECT * FROM incoming')
                        db.unregister('incoming')
            except (csv.Error, UnicodeError, ValueError) as error:
                if not strict:
                    raise
                detail = 'CSV must use UTF-8 encoding.' if isinstance(error, UnicodeError) else str(error)
                raise ValueError(f'{Path(label).name}: {detail}') from error
            if index % 40 == 0 or index == len(entries):
                print(f'Loaded {index:,}/{len(entries):,} daily reports', flush=True)
        return len(entries)

    if source.is_dir():
        paths = sorted(source.rglob('*.csv'))
        return load(paths, lambda p: p.open('rb'))
    if source.suffix.lower() == '.zip':
        with ZipFile(source) as archive:
            entries = [item for item in archive.infolist() if not item.is_dir() and item.filename.lower().endswith('.csv')]
            if strict and (len(entries) > 1_100 or sum(item.file_size for item in entries) > 256 * 1024 * 1024):
                raise ValueError('The ZIP exceeds 1,100 reports or 256 MiB of uncompressed CSV data.')
            if strict and any(item.flag_bits & 1 for item in entries):
                raise ValueError('Encrypted ZIP reports are not supported.')
            return load(sorted(item.filename for item in entries), archive.open)
    return load([source], lambda p: p.open('rb'))


def point_cells(lat, lon):
    cells = [h3.latlng_to_cell(y, x, 8) for y, x in zip(lat.to_pylist(), lon.to_pylist())]
    return pa.array(cells, type=pa.uint64())


def build(source, output, dataset, threads):
    output.parent.mkdir(parents=True, exist_ok=True)
    from tempfile import TemporaryDirectory

    with TemporaryDirectory(prefix='gsm-build-', dir=output.parent) as temp:
        scratch = Path(temp) / output.name
        build_database(source, scratch, dataset, threads)
        scratch.replace(output)


def build_database(source, scratch, dataset, threads, *, strict=False, source_name=None):
    with duckdb.connect(str(scratch), config={'threads': threads, 'memory_limit': '2GB'}) as db:
        db.execute(f'CREATE TEMP TABLE raw ({", ".join(f"{key} VARCHAR" for key in FIELDS)})')
        db.execute('CREATE TEMP TABLE report_days (day DATE)')
        file_count = ingest(db, source, strict=strict, source_name=source_name)
        if not file_count:
            raise ValueError('No CSV files found in the selected input.')
        if strict and db.execute('SELECT count(*) != count(DISTINCT day) FROM report_days').fetchone()[0]:
            raise ValueError('The upload contains more than one report for the same date.')
        db.create_function('point_cell', point_cells, ['DOUBLE', 'DOUBLE'], 'UBIGINT', type='arrow')
        db.execute(r'''
            CREATE TEMP TABLE parsed AS
            WITH normalized AS (
                SELECT
                    try_strptime(trim(start_date)||' '||trim(start_time), '%d/%m/%Y %H:%M:%S') AS start_ts,
                    try_strptime(trim(end_date)||' '||trim(end_time), '%d/%m/%Y %H:%M:%S') AS end_ts,
                    try_cast(split_part(trim(duration), ':', 1) AS INTEGER) * 3600
                       + try_cast(split_part(trim(duration), ':', 2) AS INTEGER) * 60
                       + try_cast(split_part(trim(duration), ':', 3) AS INTEGER) AS reported_seconds,
                    CASE WHEN regexp_full_match(trim(location), '[+-]?\d+(\.\d+)?\s*,\s*[+-]?\d+(\.\d+)?')
                        THEN try_cast(split_part(location, ',', 1) AS DOUBLE) END AS lon,
                    CASE WHEN lon IS NOT NULL THEN try_cast(split_part(location, ',', 2) AS DOUBLE) END AS lat,
                    CASE WHEN regexp_full_match(trim(destination), '[+-]?\d+(\.\d+)?\s*,\s*[+-]?\d+(\.\d+)?')
                        THEN try_cast(split_part(destination, ',', 1) AS DOUBLE) END AS end_lon,
                    CASE WHEN end_lon IS NOT NULL THEN try_cast(split_part(destination, ',', 2) AS DOUBLE) END AS end_lat,
                    coalesce(regexp_matches(upper(trim(description)), 'GSM\s*<\s*30\s*%'), false) AS wanted
                FROM raw
            )
            SELECT *, coalesce(end_ts >= start_ts, false) AS valid_time,
                coalesce(lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180 AND (lat != 0 OR lon != 0), false) AS valid_start,
                coalesce(end_lat BETWEEN -90 AND 90 AND end_lon BETWEEN -180 AND 180 AND (end_lat != 0 OR end_lon != 0), false) AS valid_end
            FROM normalized
        ''')
        db.execute('''CREATE TABLE pipeline AS SELECT count(*) AS raw_rows,
            count(*) FILTER (WHERE NOT wanted) AS other_category,
            count(*) FILTER (WHERE wanted AND NOT valid_time) AS invalid_time,
            ?::INTEGER AS reports, ?::VARCHAR AS dataset FROM parsed''', [file_count, dataset])
        if strict:
            invalid = db.execute('SELECT invalid_time FROM pipeline').fetchone()[0]
            if invalid:
                raise ValueError(f'{invalid:,} GSM rows have invalid dates, times, or reversed intervals. Use DD/MM/YYYY and HH:MM:SS.')
        db.execute('DROP TABLE raw')
        print('Normalizing timestamps, checking GPS and indexing H3 cells', flush=True)
        db.execute('''
            CREATE TABLE events AS
            WITH usable AS (
                SELECT start_ts, end_ts, date_diff('second', start_ts, end_ts)::INTEGER AS seconds,
                       reported_seconds, lat, lon, end_lat, end_lon, valid_start, valid_end
                FROM parsed WHERE wanted AND valid_time
            ), measured AS (
                SELECT *, CASE WHEN valid_start AND valid_end THEN
                    12742 * asin(sqrt(least(1.0, pow(sin(radians(end_lat-lat)/2),2)
                        + cos(radians(lat))*cos(radians(end_lat))*pow(sin(radians(end_lon-lon)/2),2)))) END AS km
                FROM usable
            )
            SELECT row_number() OVER (ORDER BY start_ts, end_ts, lat, lon, end_lat, end_lon, reported_seconds) AS id,
                   start_ts, end_ts, seconds, reported_seconds,
                   CASE WHEN valid_start THEN lat END AS lat, CASE WHEN valid_start THEN lon END AS lon,
                   CASE WHEN valid_end THEN end_lat END AS end_lat, CASE WHEN valid_end THEN end_lon END AS end_lon,
                   CASE WHEN valid_start THEN point_cell(lat, lon) END AS c8,
                   round(km, 3) AS km,
                   CASE WHEN NOT valid_start OR NOT valid_end THEN 'Invalid endpoint'
                        WHEN km >= 0.5 AND (seconds = 0 OR km * 3600 / greatest(seconds,1) > 140) THEN 'GPS speed flag'
                        WHEN km >= 0.3 THEN 'Moving signal drop'
                        ELSE 'Nearby endpoints' END AS segment,
                   reported_seconds IS NOT NULL AND abs(seconds - reported_seconds) > greatest(60, seconds * 0.10) AS duration_flag
            FROM measured ORDER BY id
        ''')
        db.execute('DROP TABLE parsed')
        cell_ids = [row[0] for row in db.execute('SELECT DISTINCT c8 FROM events WHERE c8 IS NOT NULL ORDER BY c8').fetchall()]
        cell_table = {'c8': pa.array(cell_ids, type=pa.uint64())}
        for resolution in (3, 4, 5, 6, 7):
            cell_table[f'c{resolution}'] = pa.array([h3.cell_to_parent(cell, resolution) for cell in cell_ids], type=pa.uint64())
        centers = [h3.cell_to_latlng(cell) for cell in cell_ids]
        cell_table['cy'] = pa.array([point[0] for point in centers], type=pa.float64())
        cell_table['cx'] = pa.array([point[1] for point in centers], type=pa.float64())
        db.register('cell_table', pa.table(cell_table))
        db.execute('CREATE TABLE cells AS SELECT * FROM cell_table')
        db.execute('''CREATE TABLE available AS
            SELECT DISTINCT day FROM report_days
            UNION SELECT DISTINCT start_ts::DATE FROM events WHERE NOT EXISTS (SELECT 1 FROM report_days)''')
        refresh_stats(db)
        if not cell_ids and not strict:
            raise ValueError('No usable, geolocated low-signal events were found.')
        result = db.execute('SELECT p.*,s.* FROM pipeline p, stats s').fetchone()
        names = [col[0] for col in db.description]
        print(dict(zip(names, result)), flush=True)


def refresh_stats(db):
    db.execute('''CREATE OR REPLACE TABLE stats AS SELECT count(*) AS event_rows,
            count(*) FILTER (WHERE c8 IS NULL) AS unmapped,
            count(*) FILTER (WHERE segment IN ('GPS speed flag', 'Invalid endpoint')) AS gps_flags,
            count(*) FILTER (WHERE duration_flag) AS duration_flags,
            count(*) FILTER (WHERE start_ts::DATE != end_ts::DATE) AS cross_midnight,
            count(*) FILTER (WHERE seconds = 0) AS zero_duration,
            min(start_ts) AS first_event, max(end_ts) AS last_event,
            quantile_cont(lat, 0.02) AS south, quantile_cont(lon, 0.02) AS west,
            quantile_cont(lat, 0.98) AS north, quantile_cont(lon, 0.98) AS east
            FROM events''')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', type=Path, default=DEFAULT_DB)
    parser.add_argument('--dataset', choices=['competition', 'demo'], default='competition')
    parser.add_argument('--threads', type=int, default=4)
    args = parser.parse_args()
    build(args.source, args.output, args.dataset, args.threads)
