"""Create fictional daily GSM reports for a public, reproducible preview."""

import argparse
import csv
from datetime import date, datetime, time, timedelta
from io import StringIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np

from backend.prepare import FIELDS, ROOT


def text_duration(seconds):
    hours, rest = divmod(seconds, 3600)
    minutes, seconds = divmod(rest, 60)
    return f'{hours:02}:{minutes:02}:{seconds:02}'


def create(output):
    rng = np.random.default_rng(2026)
    areas = [(36.75,3.06,55), (35.70,-.63,40), (36.36,6.61,36), (35.56,6.17,25),
             (36.88,7.76,17), (34.67,3.26,25), (32.49,3.68,23), (31.94,5.32,34),
             (27.87,-.28,13), (33.81,2.88,16), (36.19,5.41,23), (34.87,-1.32,20)]
    # Mirror the official archive's report calendar while keeping every event fictional.
    first = date(2023, 3, 1)
    last_report = date(2024, 3, 30)
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, 'w', compression=ZIP_DEFLATED) as archive:
        for index in range((last_report - first).days + 1):
            day = first + timedelta(days=index)
            if date(2023, 10, 1) <= day <= date(2023, 11, 30) or day == date(2023, 12, 15):
                continue
            buf = StringIO()
            writer = csv.writer(buf)
            writer.writerow(FIELDS.values())
            for zone, (latitude,longitude,volume) in enumerate(areas):
                activity = (1.0 if day.weekday() < 5 else .57) * (1.4 if 25 <= (last_report - day).days <= 30 and zone in (0,3) else 1)
                for _ in range(rng.poisson(volume*activity)):
                    start = datetime.combine(day,time()) + timedelta(seconds=int(rng.integers(0,86400)))
                    length = max(12,int(rng.lognormal(5.3+zone*.03,1.0)))
                    end = start + timedelta(seconds=length)
                    x,y = longitude+rng.normal(0,.048),latitude+rng.normal(0,.048)
                    ex,ey = x+rng.normal(0,.006),y+rng.normal(0,.006)
                    location = f'{x:.5f} , {y:.5f}' if rng.random()>.045 else '0 , 0'
                    if rng.random() < .008:
                        ex += 1.5
                    writer.writerow(['Signal GSM < 30%',start.strftime('%d/%m/%Y'),start.strftime('%H:%M:%S'),
                                     end.strftime('%d/%m/%Y'),end.strftime('%H:%M:%S'),text_duration(length),location,f'{ex:.5f} , {ey:.5f}'])
            archive.writestr(f'Synthetic GSM/{day:%B %Y}/Detailed Event Report {day:%d-%m}.csv',buf.getvalue())
    print(output)


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,default=ROOT/'data'/'demo.zip')
    create(parser.parse_args().output)
