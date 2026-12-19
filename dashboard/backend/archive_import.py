"""Validate and append new dated GSM reports to an existing prepared archive."""

from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from zipfile import BadZipFile

from .prepare import build_database, refresh_stats


MAX_UPLOAD_BYTES = 32 * 1024 * 1024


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
    if suffix not in {'.csv', '.zip'}:
        raise ValueError('Select a dated CSV report or a ZIP of dated CSV reports.')
    with TemporaryDirectory(prefix='ats-import-') as work:
        source = Path(work) / ('upload' + suffix)
        upload.save(source)
        if source.stat().st_size > MAX_UPLOAD_BYTES:
            raise ValueError('The upload exceeds the 32 MiB limit.')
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
