"""Regression checks for real archive formats and interval-aware endpoints."""

import csv
from io import BytesIO, StringIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from h3.api import basic_int as h3
import numpy as np
import pandas as pd

from backend.forecast import feature_frame
from backend.prepare import build, FIELDS
from backend.server import create_app, map_cells
import duckdb
from datetime import datetime


class PipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = TemporaryDirectory()
        demo = Path(cls.temp.name)
        source = demo/'fixture.zip'
        with ZipFile(source,'w') as archive:
            buf=StringIO()
            writer=csv.writer(buf,delimiter=';')
            writer.writerow(FIELDS.values())
            writer.writerow(['Signal GSM < 30%','01/03/2024','23:55:00','02/03/2024','00:10:00','00:15:00','3,36','3.003,36'])
            writer.writerow(['Signal GSM < 30%','02/03/2024','00:00:00','02/03/2024','00:00:00','00:00:00','0,0','0,0'])
            writer.writerow(['Signal GSM < 30%','02/03/2024','00:01:00','02/03/2024','00:00:00','00:00:00','3,36','3,36'])
            archive.writestr('Reports/Mars 2024/Detailed Event Report01-03-2024.csv',buf.getvalue())
            archive.writestr('Reports/Mars 2024/Detailed Event Report03-03-2024.csv',','.join(FIELDS.values())+'\n')
        database=demo/'fixture.duckdb'
        build(source,database,'demo',2)
        cls.client=create_app(database).test_client()

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_file_calendar_and_cleaning(self):
        info=self.client.get('/api/meta').get_json()
        self.assertEqual(info['days'],['2024-03-01','2024-03-03'])
        self.assertEqual(info['raw_rows'],3)
        self.assertEqual(info['invalid_time'],1)
        self.assertEqual(info['unmapped'],1)

    def test_window_clipping_and_zero_duration(self):
        query={'start':'2024-03-02T00:00','end':'2024-03-02T01:00'}
        item=self.client.get('/api/summary',query_string=query).get_json()
        self.assertEqual((item['count'],item['starts'],item['seconds'],item['covered_days']),(2,1,600,0))
        result=self.client.get('/api/timeline',query_string={'start':'2024-03-01T23:00','end':'2024-03-02T01:00'}).get_json()
        self.assertEqual(result['bucket'],'hour')
        self.assertEqual([item['seconds'] for item in result['points']],[300,600])
        self.assertEqual([item['count'] for item in result['points']],[1,1])

    def test_partial_viewport_counts_the_entire_displayed_cell(self):
        parent = h3.latlng_to_cell(36, 3, 4)
        children = list(h3.cell_to_children(parent, 8))[:2]
        stamp = datetime(2024, 3, 1)
        with duckdb.connect(':memory:') as db:
            db.execute('CREATE TABLE cells (c8 UBIGINT, c4 UBIGINT, cy DOUBLE, cx DOUBLE)')
            db.execute('CREATE TABLE events (c8 UBIGINT, start_ts TIMESTAMP, end_ts TIMESTAMP, seconds INT, segment VARCHAR)')
            for child in children:
                db.execute('INSERT INTO cells VALUES (?,?,?,?)', [child, parent, *h3.cell_to_latlng(child)])
                db.execute("INSERT INTO events VALUES (?, ?, ?, 0, 'Nearby endpoints')", [child, stamp, stamp])
            lat, lon = h3.cell_to_latlng(children[0])
            result = map_cells(db, stamp, datetime(2024, 3, 2), 4,
                               [lat-.00001, lon-.00001, lat+.00001, lon+.00001])
            self.assertEqual([(row['cell'], row['count']) for row in result], [(f'{parent:x}', 2)])

    def test_h3_cell_and_endpoint_filter(self):
        query={'start':'2024-03-02T00:00','end':'2024-03-02T01:00','resolution':4}
        mapped=self.client.get('/api/map',query_string=query).get_json()['cells']
        self.assertEqual(len(mapped),1)
        self.assertEqual(mapped[0]['seconds'],600)
        per_cell=self.client.get('/api/events',query_string={**query,'cell':mapped[0]['cell']}).get_json()['events']
        self.assertEqual(len(per_cell),1)
        self.assertEqual(per_cell[0]['segment'],'Moving signal drop' if per_cell[0]['km']>=.3 else 'Nearby endpoints')
        flagged=self.client.get('/api/events',query_string={**query,'kind':'gps'}).get_json()['events']
        self.assertEqual(len(flagged),1)
        self.assertEqual(flagged[0]['segment'],'Invalid endpoint')


class ForecastTests(unittest.TestCase):
    def test_features_use_preceding_values_and_preserve_gaps(self):
        days = pd.date_range('2024-01-01', periods=12)
        zone = h3.latlng_to_cell(36.75, 3.05, 5)
        daily = pd.DataFrame({'zone': zone, 'day': days, 'events': np.arange(12, dtype=float),
                              'minutes': np.arange(12, dtype=float) * 10})
        original, columns = feature_frame(daily)
        daily.loc[8, ['events', 'minutes']] = 300
        changed, _ = feature_frame(daily)
        pd.testing.assert_series_equal(original.loc[8, columns], changed.loc[8, columns])
        self.assertEqual(changed.loc[9, 'events_lag1'], 300)
        daily.loc[6, ['events', 'minutes']] = np.nan
        missing, _ = feature_frame(daily)
        self.assertTrue(pd.isna(missing.loc[8, 'events_mean7']))


class ArchiveImportTests(unittest.TestCase):
    def test_json_preview_append_and_subsequent_upload(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            source = folder / '01-03-2024.csv'
            database = folder / 'test.duckdb'
            fields = list(FIELDS.values())

            def event(day, longitude):
                return dict(zip(fields, [
                    'Signal GSM < 30%', day, '00:00:00', day, '00:01:00',
                    '00:01:00', f'{longitude},36', f'{longitude},36',
                ]))

            with source.open('w', encoding='utf-8', newline='') as report:
                writer = csv.DictWriter(report, fields)
                writer.writeheader()
                writer.writerow(event('01/03/2024', 3))
            build(source, database, 'demo', 2)
            client = create_app(database, enable_imports=True).test_client()

            def upload(action, payload):
                return client.post(
                    f'/api/import/{action}',
                    data={'archive': (BytesIO(json.dumps(payload).encode()), 'new-reports.json')},
                    headers={'X-Archive-Import': '1'},
                )

            content = [event('2024-04-01', 5), event('02/04/2024', 6)]
            self.assertEqual(upload('append', [content[0], {}]).status_code, 400)
            preview = upload('verify', content)
            self.assertEqual(preview.status_code, 200, preview.get_json())
            self.assertEqual(preview.get_json()['preview']['reports'], 2)
            self.assertEqual(client.get('/api/meta').get_json()['event_rows'], 1)
            result = upload('append', content)
            self.assertEqual(result.status_code, 200, result.get_json())
            self.assertEqual(result.get_json()['metadata']['days'], ['2024-03-01', '2024-04-01', '2024-04-02'])
            self.assertEqual(upload('append', content).status_code, 400)

            later = {'reportDate': '2024-04-03', 'events': [event('2024-04-03', 7)]}
            result = upload('append', later)
            self.assertEqual(result.status_code, 200, result.get_json())
            self.assertEqual(result.get_json()['metadata']['event_rows'], 4)
            self.assertEqual(result.get_json()['metadata']['days'][-1], '2024-04-03')

    def test_preview_append_and_reject_conflicts(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            source = folder / '01-03-2024.csv'
            database = folder / 'test.duckdb'
            forecast = folder / 'test.forecast.json'

            def report(day, longitude):
                buffer = StringIO()
                writer = csv.writer(buffer, delimiter=';')
                writer.writerow(FIELDS.values())
                writer.writerow([
                    'Signal GSM < 30%', day, '00:00:00', day, '00:01:00',
                    '00:01:00', f'{longitude},36', f'{longitude},36',
                ])
                return buffer.getvalue().encode()

            source.write_bytes(report('01/03/2024', 3))
            build(source, database, 'demo', 2)
            forecast.write_text(json.dumps({'predictions': [], 'anomalies': []}), encoding='utf-8')
            self.assertFalse(create_app(database).test_client().get('/api/meta').get_json()['imports_enabled'])
            client = create_app(database, forecast, enable_imports=True).test_client()

            def upload(action, content, name='01-04-2024.csv'):
                return client.post(
                    f'/api/import/{action}', data={'archive': (BytesIO(content), name)},
                    headers={'X-Archive-Import': '1'}, content_type='multipart/form-data',
                )

            content = report('01/04/2024', 5)
            self.assertEqual(client.get('/api/forecast').status_code, 200)
            self.assertEqual(client.post('/api/import/append').status_code, 403)
            self.assertIn('Missing CSV columns', upload('verify', b'Unknown\nvalue\n').get_json()['error'])
            invalid = report('31/02/2024', 5)
            self.assertIn('invalid dates', upload('append', invalid).get_json()['error'])
            self.assertIn('already exists', upload('verify', content, '01-03-2024.csv').get_json()['error'])
            self.assertEqual(upload('verify', content).get_json()['preview']['events'], 1)
            self.assertEqual(client.get('/api/meta').get_json()['event_rows'], 1)
            result = upload('append', content)
            self.assertEqual(result.status_code, 200, result.get_json())
            metadata = result.get_json()['metadata']
            self.assertEqual(metadata['days'], ['2024-03-01', '2024-04-01'])
            self.assertEqual((metadata['reports'], metadata['raw_rows'], metadata['event_rows']), (2, 2, 2))
            events = client.get('/api/events', query_string={
                'start': '2024-03-01T00:00', 'end': '2024-04-02T00:00',
            }).get_json()['events']
            self.assertEqual({row['id'] for row in events}, {1, 2})
            self.assertEqual(upload('append', content).status_code, 400)
            self.assertEqual(client.get('/api/meta').get_json()['event_rows'], 2)
            self.assertEqual(client.get('/api/forecast').status_code, 409)


if __name__=='__main__':
    unittest.main()
