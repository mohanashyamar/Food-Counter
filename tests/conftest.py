"""Shared pytest setup.

Sets required environment before importing backend modules and puts the backend
package on the import path. These tests exercise the real functions imported
from `server`/`security`; none of them open a live database connection (Motor's
client construction is lazy), so no Mongo instance is required.
"""
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "meal_app_test")
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-value-32-characters-long")
os.environ.setdefault("QR_SECRET", "test-qr-secret-value-32-characters-long")
os.environ.setdefault("BUSINESS_TZ", "Asia/Kolkata")
os.environ.setdefault("CORS_ORIGINS", "http://localhost:3000")

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
