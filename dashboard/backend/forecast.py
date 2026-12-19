"""Train and evaluate a pooled, next-day forecast of logged GSM incidents."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import duckdb
from h3.api import basic_int as h3
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from threadpoolctl import threadpool_limits

from .archive_import import archive_revision
from .prepare import DEFAULT_DB

TARGETS = ('events', 'minutes')
BASELINES = ('previous_day', 'previous_week', 'trailing_week_mean')


def daily_source(database, cell_limit):
    with duckdb.connect(str(database), read_only=True, config={'threads': 4, 'memory_limit': '2GB'}) as db:
        available = pd.DatetimeIndex(db.execute('SELECT day FROM available ORDER BY day').fetchnumpy()['day'])
        calendar = pd.date_range(available.min(), available.max() + pd.Timedelta(days=1))
        eligible = [day for day in available if all(day - pd.Timedelta(days=k) in available for k in range(1, 8))]
        if len(eligible) < 30:
            raise ValueError('Forecasting needs at least 30 reported days with seven consecutive prior report dates.')
        train_n = int(len(eligible) * .60)
        fit_n = int(len(eligible) * .72)
        calibration_n = int(len(eligible) * .85)
        train_days, validation, calibration, test = (eligible[:train_n], eligible[train_n:fit_n],
                                                     eligible[fit_n:calibration_n], eligible[calibration_n:])
        selected = [row[0] for row in db.execute('''
            SELECT c5 FROM events e JOIN cells c USING (c8) WHERE e.start_ts < ?::DATE + INTERVAL 1 DAY
            GROUP BY c5 ORDER BY count(*) DESC, c5 LIMIT ?
        ''', [train_days[-1].date(), cell_limit]).fetchall()]
        db.register('modeled', pd.DataFrame({'c5': np.asarray(selected, dtype=np.uint64)}))
        data = db.execute('''
            WITH selected AS (
                SELECT e.start_ts, e.end_ts, c.c5 FROM events e JOIN cells c USING (c8) JOIN modeled m USING (c5)
            )
            SELECT c5 AS zone, bin::DATE AS day,
                   sum((bin = date_trunc('day', start_ts))::INT) AS events,
                   sum(date_diff('second', greatest(start_ts, bin), least(end_ts, bin + INTERVAL 1 DAY))) / 60.0 AS minutes
            FROM selected, unnest(generate_series(date_trunc('day', start_ts),
                date_trunc('day', greatest(start_ts, end_ts - INTERVAL 1 MICROSECOND)), INTERVAL 1 DAY)) AS bins(bin)
            GROUP BY 1, 2
        ''').df()
        dataset = db.execute('SELECT dataset FROM pipeline').fetchone()[0]
        revision = archive_revision(db)
    index = pd.MultiIndex.from_product([selected, calendar], names=['zone', 'day'])
    daily = data.set_index(['zone', 'day']).reindex(index).fillna(0).reset_index()
    daily.loc[~daily.day.isin(available), list(TARGETS)] = np.nan
    return daily, selected, available, (train_days, validation, calibration, test), dataset, revision


def feature_frame(daily):
    data = daily.copy()
    data['weekday'] = data.day.dt.dayofweek
    data['month_sin'] = np.sin(data.day.dt.month * np.pi / 6)
    data['month_cos'] = np.cos(data.day.dt.month * np.pi / 6)
    centers = {int(cell): h3.cell_to_latlng(int(cell)) for cell in data.zone.unique()}
    data['latitude'] = data.zone.map(lambda cell: centers[cell][0])
    data['longitude'] = data.zone.map(lambda cell: centers[cell][1])
    features = ['weekday', 'month_sin', 'month_cos', 'latitude', 'longitude']
    for target in TARGETS:
        grouped = data.groupby('zone', sort=False)[target]
        for lag in (1, 2, 3, 7):
            column = f'{target}_lag{lag}'
            data[column] = grouped.shift(lag)
            features.append(column)
        for width in (3, 7):
            column = f'{target}_mean{width}'
            data[column] = grouped.transform(lambda values: values.shift(1).rolling(width).mean())
            features.append(column)
        column = f'{target}_std7'
        data[column] = grouped.transform(lambda values: values.shift(1).rolling(7).std())
        features.append(column)
    return data, features


def predictions(model, frame, features, target):
    return {
        'model': model.predict(frame[features]),
        'previous_day': frame[f'{target}_lag1'].to_numpy(),
        'previous_week': frame[f'{target}_lag7'].to_numpy(),
        'trailing_week_mean': frame[f'{target}_mean7'].to_numpy(),
    }


def measures(actual, estimated):
    absolute = np.abs(estimated - actual)
    return {'mae': float(absolute.mean()), 'rmse': float(np.sqrt(np.mean((estimated - actual) ** 2))),
            'wape': float(absolute.sum() / actual.sum()) if actual.sum() else None}


def train_model(frame, features, target):
    model = HistGradientBoostingRegressor(loss='poisson', learning_rate=.07, max_iter=150,
                                          max_leaf_nodes=23, min_samples_leaf=30, l2_regularization=2,
                                          early_stopping=False, random_state=2026)
    return model.fit(frame[features], frame[target])


def benchmark(data, features, split, forecast_day):
    initial, validation, calibration, test = [data[data.day.isin(days)].copy() for days in split]
    latest = data[data.day.eq(forecast_day)].dropna(subset=['events_mean7', 'minutes_mean7']).copy()
    result, models, estimates, backtest = {}, {}, {}, []
    for target in TARGETS:
        initial_model = train_model(initial, features, target)
        validation_predictions = predictions(initial_model, validation, features, target)
        validation_scores = {name: measures(validation[target].to_numpy(), values) for name, values in validation_predictions.items()}
        winner = min(validation_scores, key=lambda name: validation_scores[name]['mae'])
        model = train_model(pd.concat([initial, validation]), features, target)
        models[target] = model
        cal_predictions = predictions(model, calibration, features, target)[winner]
        errors = np.abs(cal_predictions - calibration[target].to_numpy()) / np.sqrt(np.maximum(1, cal_predictions))
        rank = min(len(errors) - 1, int(np.ceil(.9 * (len(errors) + 1))) - 1)
        radius = float(np.sort(errors)[rank])
        test_predictions = predictions(model, test, features, target)
        actual = test[target].to_numpy()
        predicted = test_predictions[winner]
        band = radius * np.sqrt(np.maximum(1, predicted))
        coverage = float(np.mean((actual >= np.maximum(0, predicted - band)) & (actual <= predicted + band)))
        result[target] = {'deployed': winner, 'validation': validation_scores,
                          'test': {name: measures(actual, values) for name, values in test_predictions.items()},
                          'coverage': coverage, 'calibration_radius': radius}
        if len(latest):
            projected = predictions(model, latest, features, target)[winner]
            spread = radius * np.sqrt(np.maximum(1, projected))
            estimates[target] = (projected, np.maximum(0, projected - spread), projected + spread)
        if target == 'events':
            check = test[['day', target]].copy()
            check['estimated'] = predicted
            for day, values in check.groupby('day'):
                backtest.append({'day': day.date().isoformat(), 'actual': round(float(values[target].sum()), 2),
                                 'predicted': round(float(values.estimated.sum()), 2)})
    forecasts = []
    for index, cell in enumerate(latest.zone):
        payload = {t: {key: round(float(values[index]), 2) for key, values in zip(('value', 'low', 'high'), estimates[t])} for t in TARGETS}
        forecasts.append({'cell': f'{int(cell):x}', **payload})
    forecasts.sort(key=lambda item: item['events']['value'], reverse=True)
    return result, models, forecasts, backtest


def detect_anomalies(daily, available):
    dates = available[-14:]
    alerts = []
    for zone, frame in daily.groupby('zone', sort=False):
        for day in dates:
            history = frame[(frame.day < day) & (frame.day >= day - pd.Timedelta(days=42))].dropna(subset=list(TARGETS))
            if len(history) < 14:
                continue
            same_day = history[history.day.dt.dayofweek.eq(day.dayofweek)]
            core = same_day if len(same_day) >= 4 else history
            actual = frame.loc[frame.day.eq(day)].iloc[0]
            for target in TARGETS:
                level = float(core[target].median())
                mad = float((core[target] - level).abs().median())
                score = (actual[target] - level) / max(1.4826 * mad, np.sqrt(max(level, 1)), 1)
                if score >= 3.5 and actual[target] - level >= (5 if target == 'events' else 30):
                    alerts.append({'cell': f'{int(zone):x}', 'day': day.date().isoformat(), 'metric': target,
                                   'value': round(float(actual[target]), 2), 'baseline': round(level, 2),
                                   'score': round(float(score), 2), 'reference_days': len(core)})
    return sorted(alerts, key=lambda item: (-item['score'], item['day'], item['cell']))[:50]


def run(database, output, cell_limit):
    daily, cells, available, split, dataset, revision = daily_source(database, cell_limit)
    frame, features = feature_frame(daily)
    forecast_day = available.max() + pd.Timedelta(days=1)
    with threadpool_limits(limits=4):
        metrics, models, forecasts, backtest = benchmark(frame, features, split, forecast_day)
    result = {
        'dataset': dataset, 'archive_revision': revision, 'last_report': available.max().date().isoformat(), 'forecast_day': forecast_day.date().isoformat(),
        'resolution': 5, 'zone_count': len(cells), 'metrics': metrics, 'predictions': forecasts,
        'backtest': backtest, 'anomalies': detect_anomalies(daily, available),
        'splits': {name: {'start': days[0].date().isoformat(), 'end': days[-1].date().isoformat(), 'days': len(days), 'rows': len(days) * len(cells)}
                   for name, days in zip(('training', 'validation', 'calibration', 'test'), split)},
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    result_path = output.with_suffix('.pending')
    result_path.write_text(json.dumps(result, indent=2, allow_nan=False), encoding='utf-8')
    model_path = output.with_suffix('.joblib')
    model_tmp = model_path.with_suffix('.pending-model')
    joblib.dump({'models': models, 'features': features, 'cells': cells, 'metrics': metrics}, model_tmp, compress=3)
    model_tmp.replace(model_path)
    result_path.replace(output)
    print(json.dumps({key: result[key] for key in ('dataset', 'zone_count', 'splits', 'metrics')}, indent=2), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', type=Path, default=DEFAULT_DB)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--cells', type=int, default=48)
    args = parser.parse_args()
    if not 1 <= args.cells <= 200:
        parser.error('--cells must be between 1 and 200')
    run(args.db, args.output or args.db.with_suffix('.forecast.json'), args.cells)
