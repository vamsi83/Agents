import json
import os
import sqlite3
from contextlib import contextmanager

DB_PATH = os.path.join(os.path.dirname(__file__), "joyrides.db")


@contextmanager
def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                phone TEXT,
                password TEXT NOT NULL,
                tier TEXT NOT NULL DEFAULT 'JoyClub Gold',
                wallet_balance INTEGER NOT NULL DEFAULT 1500
            );

            CREATE TABLE IF NOT EXISTS bookings (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                type TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Confirmed',
                created_at TEXT NOT NULL,
                title TEXT NOT NULL,
                subtitle TEXT NOT NULL,
                travel_date TEXT NOT NULL,
                total_amount INTEGER NOT NULL,
                discount_applied INTEGER NOT NULL DEFAULT 0,
                promo_code TEXT,
                details_json TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id)
            );

            CREATE TABLE IF NOT EXISTS saved_items (
                user_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                item_id TEXT NOT NULL,
                PRIMARY KEY (user_id, kind, item_id),
                FOREIGN KEY (user_id) REFERENCES users(id)
            );
            """
        )

        # Seed demo user if not present
        existing = conn.execute("SELECT id FROM users WHERE id = 'USR-1'").fetchone()
        if not existing:
            conn.execute(
                """
                INSERT INTO users (id, name, email, phone, password, tier, wallet_balance)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "USR-1",
                    "Aarav Sharma",
                    "aarav@joyrides.com",
                    "+91 98765 43210",
                    "demo",
                    "JoyClub Gold",
                    4500,
                ),
            )

            sample_bookings = [
                (
                    "JR-FL-89241",
                    "USR-1",
                    "flight",
                    "Confirmed",
                    "2026-12-01T10:15:00Z",
                    "New Delhi (DEL) → Mumbai (BOM)",
                    "IndiGo 6E-2145 · Non-stop · Economy",
                    "2026-12-18",
                    5049,
                    800,
                    "JOYFLY800",
                    json.dumps(
                        {
                            "from": "DEL",
                            "to": "BOM",
                            "depTime": "06:15",
                            "arrTime": "08:25",
                            "passengers": ["Aarav Sharma"],
                            "seats": ["14A"],
                            "pnr": "JR9P4M",
                        }
                    ),
                ),
                (
                    "JR-HT-44109",
                    "USR-1",
                    "hotel",
                    "Confirmed",
                    "2026-11-28T16:40:00Z",
                    "Taj Fort Aguada Resort & Spa",
                    "Goa · Superior Garden View · 2 Nights",
                    "2026-12-24",
                    27400,
                    3000,
                    "JOYSTAY15",
                    json.dumps(
                        {
                            "city": "Goa",
                            "checkIn": "2026-12-24",
                            "checkOut": "2026-12-26",
                            "guests": 2,
                            "rooms": 1,
                            "mealPlan": "Breakfast Included",
                            "confirmationNo": "JR-TAJ-882",
                        }
                    ),
                ),
            ]
            conn.executemany(
                """
                INSERT INTO bookings (
                    id, user_id, type, status, created_at, title, subtitle,
                    travel_date, total_amount, discount_applied, promo_code, details_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                sample_bookings,
            )

            conn.executemany(
                "INSERT INTO saved_items (user_id, kind, item_id) VALUES (?, ?, ?)",
                [("USR-1", "hotel", "JR-HT-101"), ("USR-1", "package", "JR-PK-102")],
            )


def row_to_user(row):
    if not row:
        return None
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "phone": row["phone"],
        "tier": row["tier"],
        "walletBalance": row["wallet_balance"],
    }


def row_to_booking(row):
    return {
        "id": row["id"],
        "userId": row["user_id"],
        "type": row["type"],
        "status": row["status"],
        "createdAt": row["created_at"],
        "title": row["title"],
        "subtitle": row["subtitle"],
        "travelDate": row["travel_date"],
        "totalAmount": row["total_amount"],
        "discountApplied": row["discount_applied"],
        "promoCode": row["promo_code"],
        "details": json.loads(row["details_json"]),
    }
