import json
import os
import random
import time
from datetime import datetime, timezone
from typing import Optional

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel

from database import get_conn, init_db, row_to_booking, row_to_user
from seed import AIRLINES, AIRPORTS, BASE_FLIGHTS, HOTELS, PACKAGES, PROMO_CODES

BASE_DIR = os.path.dirname(__file__)

app = FastAPI(title="joyrides.com — Flights, Hotels & Holidays", version="1.0.0")
app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")
templates = Jinja2Templates(directory=os.path.join(BASE_DIR, "templates"))


@app.on_event("startup")
def on_startup():
    init_db()


class LoginPayload(BaseModel):
    email: str
    password: str


class RegisterPayload(BaseModel):
    name: str
    email: str
    phone: Optional[str] = ""
    password: str


class BookingPayload(BaseModel):
    type: str
    title: str
    subtitle: str = ""
    travelDate: str
    totalAmount: int
    discountApplied: int = 0
    promoCode: Optional[str] = None
    details: dict = {}


class SaveTogglePayload(BaseModel):
    kind: str
    itemId: str


def build_dynamic_flights(origin: str, dest: str):
    from_ap = next((a for a in AIRPORTS if a["code"] == origin), None)
    to_ap = next((a for a in AIRPORTS if a["code"] == dest), None)
    if not from_ap or not to_ap or origin == dest:
        return []

    is_intl = from_ap["country"] != to_ap["country"]
    base_price = 15800 if is_intl else 4200
    base_dur = 260 if is_intl else 125
    slots = [
        {"dep": "06:45", "airlineIdx": 0, "stops": 0, "mult": 1.0},
        {"dep": "10:20", "airlineIdx": 2, "stops": 0, "mult": 1.24},
        {"dep": "14:55", "airlineIdx": 1, "stops": 0, "mult": 1.12},
        {"dep": "18:30", "airlineIdx": 3, "stops": 0, "mult": 0.94},
        {"dep": "21:40", "airlineIdx": 4, "stops": 1, "mult": 0.85},
    ]

    result = []
    for idx, slot in enumerate(slots):
        airline = AIRLINES[5 if (is_intl and idx == 1) else slot["airlineIdx"]]
        dur = base_dur + slot["stops"] * 85 + idx * 8
        dh, dm = map(int, slot["dep"].split(":"))
        total_mins = dh * 60 + dm + dur
        arr_h = str((total_mins // 60) % 24).zfill(2)
        arr_m = str(total_mins % 60).zfill(2)
        num = 300 + ((ord(origin[0]) + ord(dest[1]) + idx * 37) % 650)

        result.append(
            {
                "id": f"DYN-{origin}-{dest}-{idx}",
                "airline": airline["name"],
                "airlineCode": airline["code"],
                "flightNumber": f"{airline['code']}-{num}",
                "from": origin,
                "to": dest,
                "depTime": slot["dep"],
                "arrTime": f"{arr_h}:{arr_m}",
                "durationMins": dur,
                "stops": slot["stops"],
                "stopCity": "Hyderabad (HYD)" if slot["stops"] else None,
                "price": round((base_price * slot["mult"]) / 10) * 10,
                "refundable": idx % 2 == 1,
                "mealIncluded": idx in (1, 2),
                "baggage": "25 kg Check-in · 7 kg Cabin" if idx == 1 else "15 kg Check-in · 7 kg Cabin",
                "aircraft": "Boeing 777-300ER" if is_intl else "Airbus A320neo",
                "occupiedSeats": ["1A", "2C", "4D", "6B", "8E", "10F"],
            }
        )
    return result


@app.get("/", response_class=HTMLResponse)
def index(request: Request):
    return templates.TemplateResponse(request=request, name="index.html")


@app.get("/api/meta")
def get_meta():
    return {"airports": AIRPORTS, "airlines": AIRLINES, "promos": PROMO_CODES}


@app.get("/api/flights")
def search_flights(
    origin: str = "DEL",
    dest: str = "BOM",
    cabin: str = "Economy",
    stops: str = "all",
    airlines: str = "",
    maxPrice: Optional[int] = None,
    sort: str = "price",
):
    matches = [dict(f) for f in BASE_FLIGHTS if f["from"] == origin and f["to"] == dest]
    if not matches:
        matches = build_dynamic_flights(origin, dest)

    cabin_mult = 2.45 if cabin == "Business" else (1.45 if cabin == "Premium Economy" else 1.0)
    enriched = []
    for f in matches:
        info = next((a for a in AIRLINES if a["code"] == f["airlineCode"]), AIRLINES[0])
        enriched.append(
            {
                **f,
                "cabin": cabin,
                "price": round((f["price"] * cabin_mult) / 10) * 10,
                "airlineInfo": info,
            }
        )

    if stops == "nonstop":
        enriched = [f for f in enriched if f["stops"] == 0]
    elif stops == "1stop":
        enriched = [f for f in enriched if f["stops"] == 1]

    if airlines:
        allowed = [c for c in airlines.split(",") if c]
        if allowed:
            enriched = [f for f in enriched if f["airlineCode"] in allowed]

    if maxPrice and maxPrice > 0:
        enriched = [f for f in enriched if f["price"] <= maxPrice]

    if sort == "duration":
        enriched.sort(key=lambda f: f["durationMins"])
    elif sort == "departure":
        enriched.sort(key=lambda f: f["depTime"])
    else:
        enriched.sort(key=lambda f: f["price"])

    return {"flights": enriched}


@app.get("/api/hotels")
def search_hotels(
    city: str = "",
    minRating: Optional[float] = None,
    maxPrice: Optional[int] = None,
    propertyType: str = "All",
    amenity: str = "",
    sort: str = "popular",
):
    items = list(HOTELS)

    if city and city != "All":
        q = city.lower()
        items = [
            h
            for h in items
            if q in h["city"].lower() or q in h["area"].lower() or q in h["name"].lower()
        ]

    if minRating is not None:
        items = [h for h in items if h["rating"] >= minRating]

    if maxPrice and maxPrice > 0:
        items = [h for h in items if h["pricePerNight"] <= maxPrice]

    if propertyType and propertyType != "All":
        items = [h for h in items if h["propertyType"] == propertyType]

    if amenity:
        req = [a for a in amenity.split(",") if a]
        if req:
            items = [h for h in items if all(a in h["amenities"] for a in req)]

    if sort == "price_asc":
        items.sort(key=lambda h: h["pricePerNight"])
    elif sort == "price_desc":
        items.sort(key=lambda h: h["pricePerNight"], reverse=True)
    elif sort == "rating":
        items.sort(key=lambda h: h["rating"], reverse=True)
    else:
        items.sort(key=lambda h: h["reviewCount"], reverse=True)

    return {"hotels": items}


@app.get("/api/packages")
def search_packages(theme: str = "All", q: str = ""):
    items = list(PACKAGES)
    if theme and theme != "All":
        items = [p for p in items if p["theme"].lower() == theme.lower()]
    if q.strip():
        term = q.strip().lower()
        items = [
            p
            for p in items
            if term in p["title"].lower()
            or term in p["destination"].lower()
            or term in p["country"].lower()
        ]
    return {"packages": items}


@app.get("/api/auth/me")
def get_me(x_user_id: str = Header(default="USR-1")):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (x_user_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="User not found")
    return {"user": row_to_user(row)}


@app.post("/api/auth/login")
def login(payload: LoginPayload):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = LOWER(?) AND password = ?",
            (payload.email.strip(), payload.password),
        ).fetchone()
    if not row:
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password. Try aarav@joyrides.com / demo",
        )
    return {"user": row_to_user(row)}


@app.post("/api/auth/register", status_code=201)
def register(payload: RegisterPayload):
    with get_conn() as conn:
        exists = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = LOWER(?)", (payload.email.strip(),)
        ).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="Email already registered")
        uid = f"USR-{int(time.time() * 1000)}"
        conn.execute(
            """
            INSERT INTO users (id, name, email, phone, password, tier, wallet_balance)
            VALUES (?, ?, ?, ?, ?, 'JoyClub Explorer', 1500)
            """,
            (uid, payload.name.strip(), payload.email.strip(), payload.phone or "+91 90000 00000", payload.password),
        )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    return {"user": row_to_user(row)}


@app.get("/api/bookings")
def list_bookings(x_user_id: str = Header(default="USR-1")):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC",
            (x_user_id,),
        ).fetchall()
    return {"bookings": [row_to_booking(r) for r in rows]}


@app.post("/api/bookings", status_code=201)
def create_booking(payload: BookingPayload, x_user_id: str = Header(default="USR-1")):
    prefix = "FL" if payload.type == "flight" else ("HT" if payload.type == "hotel" else "PK")
    booking_id = f"JR-{prefix}-{random.randint(10000, 99999)}"
    created_at = datetime.now(timezone.utc).isoformat()

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO bookings (
                id, user_id, type, status, created_at, title, subtitle,
                travel_date, total_amount, discount_applied, promo_code, details_json
            ) VALUES (?, ?, ?, 'Confirmed', ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                booking_id,
                x_user_id,
                payload.type,
                created_at,
                payload.title,
                payload.subtitle,
                payload.travelDate,
                payload.totalAmount,
                payload.discountApplied,
                payload.promoCode,
                json.dumps(payload.details),
            ),
        )
        row = conn.execute("SELECT * FROM bookings WHERE id = ?", (booking_id,)).fetchone()
    return {"booking": row_to_booking(row)}


@app.patch("/api/bookings/{booking_id}/cancel")
def cancel_booking(booking_id: str, x_user_id: str = Header(default="USR-1")):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM bookings WHERE id = ? AND user_id = ?",
            (booking_id, x_user_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Booking not found")
        conn.execute("UPDATE bookings SET status = 'Cancelled' WHERE id = ?", (booking_id,))
        updated = conn.execute("SELECT * FROM bookings WHERE id = ?", (booking_id,)).fetchone()
    return {"booking": row_to_booking(updated)}


@app.get("/api/saved")
def get_saved(x_user_id: str = Header(default="USR-1")):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT kind, item_id FROM saved_items WHERE user_id = ?", (x_user_id,)
        ).fetchall()
    return {"saved": [{"kind": r["kind"], "itemId": r["item_id"]} for r in rows]}


@app.post("/api/saved/toggle")
def toggle_saved(payload: SaveTogglePayload, x_user_id: str = Header(default="USR-1")):
    with get_conn() as conn:
        exists = conn.execute(
            "SELECT 1 FROM saved_items WHERE user_id = ? AND kind = ? AND item_id = ?",
            (x_user_id, payload.kind, payload.itemId),
        ).fetchone()
        if exists:
            conn.execute(
                "DELETE FROM saved_items WHERE user_id = ? AND kind = ? AND item_id = ?",
                (x_user_id, payload.kind, payload.itemId),
            )
        else:
            conn.execute(
                "INSERT INTO saved_items (user_id, kind, item_id) VALUES (?, ?, ?)",
                (x_user_id, payload.kind, payload.itemId),
            )
        rows = conn.execute(
            "SELECT kind, item_id FROM saved_items WHERE user_id = ?", (x_user_id,)
        ).fetchall()
    return {"saved": [{"kind": r["kind"], "itemId": r["item_id"]} for r in rows]}
