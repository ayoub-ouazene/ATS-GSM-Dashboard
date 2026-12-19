"""Validate and append new dated GSM reports to an existing prepared archive."""

from collections import defaultdict
import csv
from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from zipfile import BadZipFile

from .prepare import FIELDS, build_database, refresh_stats


MAX_UPLOAD_BYTES = 32 * 1024 * 1024
REPORT_FIELDS = tuple(FIELDS.values())
NULLABLE_FIELDS = {'TotalDuration', 'StartLongLat', 'EndLongLat'}


def json_report_date(value, field):
    if isinstance(value, str):
        date_format = '%d/%m/%Y' if '/' in value else '%Y-%m-%d'
        try:
            day = datetime.strptime(value.strip(), date_format).date()
            if 2000 <= day.year <= 2099:
                return day
        except ValueError:
            pass
    raise ValueError(f'{field}: use a valid date in YYYY-MM-DD or DD/MM/YYYY format (2000–2099).')


def stage_json_reports(source, folder):
    """Convert GSM event objects into dated inputs for the existing report pipeline."""
    try:
        payload = json.loads(source.read_text(encoding='utf-8-sig'))
    except UnicodeError as error:
        raise ValueError('JSON must use UTF-8 encoding.') from error
    except (ValueError, RecursionError) as error:
        raise ValueError('The upload contains invalid JSON.') from error

    explicit_day = None
    if isinstance(payload, dict) and 'events' in payload:
        if 'reportDate' in payload:
            explicit_day = json_report_date(payload['reportDate'], 'reportDate')
        payload = payload['events']
    if not isinstance(payload, list) or (not payload and explicit_day is None):
        raise ValueError('Provide a JSON array of GSM event objects or an object with reportDate and events.')

    reports = defaultdict(list)
    if explicit_day is not None:
        reports[explicit_day] = []
    for index, event in enumerate(payload, 1):
        label = f'JSON event {index}'
        if not isinstance(event, dict):
            raise ValueError(f'{label} must be an object.')
        missing = set(REPORT_FIELDS) - event.keys()
        if missing:
            raise ValueError(f'{label}: missing fields: {", ".join(sorted(missing))}.')
        for field in REPORT_FIELDS:
            value = event[field]
            if not isinstance(value, str) and not (value is None and field in NULLABLE_FIELDS):
                raise ValueError(f'{label}: {field} must be a string' + (' or null.' if field in NULLABLE_FIELDS else '.'))

        start = json_report_date(event['EventStartDate'], f'{label} EventStartDate')
        end = json_report_date(event['EventEndDate'], f'{label} EventEndDate')
        event['EventStartDate'] = start.strftime('%d/%m/%Y')
        event['EventEndDate'] = end.strftime('%d/%m/%Y')
        reports[explicit_day or start].append(event)

    if len(reports) > 1_100:
        raise ValueError('The JSON exceeds 1,100 report dates.')
    folder.mkdir()
    for day, events in reports.items():
        path = folder / day.strftime('%d-%m-%Y.csv')
        with path.open('w', encoding='utf-8', newline='') as report:
            writer = csv.DictWriter(report, REPORT_FIELDS, extrasaction='ignore')
            writer.writeheader()
            writer.writerows(events)
    return folder


def archive_revision(db):
    exists = db.execute("""
        SELECT count(*) FROM information_schema.tables
        WHERE table_catalog = current_database() AND table_schema = 'main'
          AND table_name = 'archive_state'
    """).fetchone()[0]
    return db.execute('SELECT revision FROM archive_state').fetchone()[0] if exists else None


def check_overlap(db):
    overlap = db.execute('''
        SELECT min(day) FROM incoming.available JOIN available USING (day)
    ''').fetchone()[0]
    if overlap:
        raise ValueError(f'A report for {overlap.isoformat()} already exists in the archive.')

    duplicate = db.execute('''
        SELECT 1 FROM events e JOIN incoming.events i ON e.start_ts = i.start_ts
        AND e.end_ts = i.end_ts
        AND e.reported_seconds IS NOT DISTINCT FROM i.reported_seconds
        AND e.lat IS NOT DISTINCT FROM i.lat AND e.lon IS NOT DISTINCT FROM i.lon
        AND e.end_lat IS NOT DISTINCT FROM i.end_lat AND e.end_lon IS NOT DISTINCT FROM i.end_lon
        LIMIT 1
    ''').fetchone()
    if duplicate:
        raise ValueError('The upload contains an event already in the archive.')


def append_reports(db, revision):
    db.execute('''
        INSERT INTO events BY NAME
        SELECT * REPLACE (id + (SELECT coalesce(max(id), 0) FROM events) AS id)
        FROM incoming.events
    ''')
    db.execute('''
        INSERT INTO cells BY NAME
        SELECT additions.* FROM incoming.cells AS additions ANTI JOIN cells USING (c8)
    ''')
    db.execute('INSERT INTO available SELECT day FROM incoming.available')
    db.execute('''
        UPDATE pipeline AS p SET
            raw_rows = p.raw_rows + i.raw_rows,
            other_category = p.other_category + i.other_category,
            reports = p.reports + i.reports
        FROM incoming.pipeline AS i
    ''')
    refresh_stats(db)
    db.execute('CREATE OR REPLACE TABLE archive_state AS SELECT ?::VARCHAR AS revision', [revision])


def import_reports(connect, upload, *, append=False):
    # The original name is only used to extract the report date, never as a path.
    name = Path((upload.filename or '').replace('\\', '/')).name
    suffix = Path(name).suffix.lower()
    if suffix not in {'.csv', '.zip', '.json'}:
        raise ValueError('Select a dated CSV report, a ZIP of dated CSV reports, or a JSON file of GSM events.')
    with TemporaryDirectory(prefix='ats-import-') as work:
        source = Path(work) / ('upload' + suffix)
        upload.save(source)
        if source.stat().st_size > MAX_UPLOAD_BYTES:
            raise ValueError('The upload exceeds the 32 MiB limit.')
        if suffix == '.json':
            source = stage_json_reports(source, Path(work) / 'reports')
        staged = Path(work) / 'stage.duckdb'
        try:
            build_database(source, staged, 'import', 2, strict=True, source_name=name)
        except (BadZipFile, NotImplementedError) as error:
            raise ValueError('The ZIP could not be read. Use a standard ZIP of CSV reports.') from error
        with connect() as db:
            escaped = staged.as_posix().replace("'", "''")
            db.execute(f"ATTACH '{escaped}' AS incoming (READ_ONLY)")
            db.execute('BEGIN TRANSACTION')
            try:
                check_overlap(db)
                metrics = db.execute('''
                    SELECT reports, raw_rows, event_rows, unmapped, gps_flags, other_category,
                           (SELECT min(day) FROM incoming.available),
                           (SELECT max(day) FROM incoming.available)
                    FROM incoming.pipeline, incoming.stats
                ''').fetchone()
                keys = ('reports', 'rows', 'events', 'unmapped', 'gps_flags', 'other_category', 'from', 'to')
                result = dict(zip(keys, (*metrics[:6], metrics[6].isoformat(), metrics[7].isoformat())))
                if append:
                    append_reports(db, uuid4().hex)
                db.execute('COMMIT')
            except Exception:
                db.execute('ROLLBACK')
                raise
            finally:
                db.execute('DETACH incoming')
        return result
