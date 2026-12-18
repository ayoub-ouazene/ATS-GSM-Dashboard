"""Regression checks for real archive formats and interval-aware endpoints."""

import csv
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from h3.api import basic_int as h3
import numpy as np
import pandas as pd

from forecast import feature_frame
from prepare import build, FIELDS
from server import create_app, map_cells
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


if __name__=='__main__':
    unittest.main()
