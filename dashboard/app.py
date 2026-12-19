"""Serve the exported Next.js dashboard and its synthetic archive on Vercel."""

from base64 import b64encode
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import re

from flask import request, send_from_directory

from backend.server import create_app


ROOT = Path(__file__).resolve().parent
HOSTED = ROOT / 'hosted_data'
PUBLIC = ROOT / 'public'
app = create_app(HOSTED / 'demo.duckdb', documents=HOSTED)


@lru_cache(maxsize=1)
def page_policy():
    # Permit only the inline bootstrap scripts emitted by the Next.js export.
    html = (PUBLIC / 'index.html').read_text(encoding='utf-8')
    scripts = re.findall(r'<script\b[^>]*>(.*?)</script>', html, re.DOTALL)
    hashes = ' '.join(f"'sha256-{b64encode(sha256(script.encode()).digest()).decode()}'"
                      for script in scripts if script)
    return (f"default-src 'self'; script-src 'self' {hashes}; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            "object-src 'none'; frame-ancestors 'none'")


@app.get('/')
def dashboard():
    response = send_from_directory(PUBLIC, 'index.html')
    response.headers['Content-Security-Policy'] = page_policy()
    return response


@app.get('/_next/<path:asset>')
def next_asset(asset):
    return send_from_directory(PUBLIC / '_next', asset)


@app.get('/static/<path:asset>')
def map_asset(asset):
    return send_from_directory(PUBLIC / 'static', asset)


@app.get('/ats-logo.jpg')
@app.get('/wilayas.json')
def geography_asset():
    return send_from_directory(PUBLIC, request.path[1:])
