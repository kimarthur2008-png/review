from fastapi import FastAPI, HTTPException, Request, Query
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field, EmailStr
from pymongo import MongoClient
from bson import ObjectId
from datetime import datetime
from typing import List, Optional
import os
from dotenv import load_dotenv

load_dotenv()

# ─── MongoDB Atlas ───────────────────────────────────────────
MONGO_URL = os.getenv(
    "MONGO_URL",
    "mongodb+srv://musuratovchyngyz_db_user:JFcA9zoDXDy15yAB@review.zxyr81a.mongodb.net/"
)
client = MongoClient(MONGO_URL, tls=True, tlsAllowInvalidCertificates=True)
db = client["Review_system"]

restaurants_col = db["restaurants"]
reviews_col     = db["reviews"]
users_col       = db["users"]

# ─── FastAPI ─────────────────────────────────────────────────
app = FastAPI(title="Restaurant Reviews")

app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

# ─── Schemas ─────────────────────────────────────────────────
class ReviewIn(BaseModel):
    restaurant_id: str
    user_id: Optional[str] = None
    author: str = Field(..., min_length=1, max_length=50)
    rating: int = Field(..., ge=1, le=5)
    text: str   = Field(..., min_length=3, max_length=500)
    new_restaurant_name: Optional[str] = None
    new_restaurant_cuisine: Optional[str] = None
    new_restaurant_city: Optional[str] = None
    new_restaurant_street: Optional[str] = None

class UserIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    email: str = Field(..., min_length=3, max_length=120)

# ─── Helper ──────────────────────────────────────────────────
def fix(doc: dict) -> dict:
    doc["id"] = str(doc.pop("_id"))
    return doc

# ─── Routes ──────────────────────────────────────────────────

@app.get("/", response_class=HTMLResponse)
async def home(request: Request):
    return templates.TemplateResponse(request, "index.html")


# ── Users ────────────────────────────────────────────────────

@app.get("/api/users")
def get_users():
    docs = list(users_col.find().sort("name", 1))
    return [fix(d) for d in docs]


@app.post("/api/users", status_code=201)
def register_user(data: UserIn):
    existing = users_col.find_one({"email": data.email.lower().strip()})
    if existing:
        raise HTTPException(status_code=409, detail="Пользователь с таким email уже существует")
    user = {
        "name": data.name.strip(),
        "email": data.email.lower().strip(),
        "created_at": datetime.utcnow().isoformat(),
    }
    result = users_col.insert_one(user)
    user["id"] = str(result.inserted_id)
    user.pop("_id", None)
    return user


# ── Restaurants ──────────────────────────────────────────────

@app.get("/api/restaurants")
def get_restaurants(search: Optional[str] = None):
    query = {}
    if search:
        query["name"] = {"$regex": search, "$options": "i"}
    docs = list(restaurants_col.find(query).sort("name", 1))
    return [fix(d) for d in docs]


@app.post("/api/restaurants", status_code=201)
def create_restaurant(data: dict):
    new = {
        "name": data["name"],
        "cuisine": data.get("cuisine", ""),
        "tags": data.get("tags", []),
        "address": {"city": data.get("city", ""), "street": data.get("street", "")},
        "attributes": {"delivery": False, "outdoor_seating": False, "halal": False, "price_range": "$"},
        "stats": {"avg_rating": 0, "review_count": 0},
        "created_at": datetime.utcnow(),
    }
    result = restaurants_col.insert_one(new)
    new["_id"] = result.inserted_id
    return fix(new)


# ── Reviews ──────────────────────────────────────────────────

@app.get("/api/reviews")
def get_all_reviews(
    search: Optional[str] = Query(None),
    rating: Optional[int] = Query(None, ge=1, le=5),
    restaurant_id: Optional[str] = Query(None),
):
    query = {}
    if rating:
        query["rating"] = rating
    if restaurant_id:
        try:
            query["restaurant_id"] = ObjectId(restaurant_id)
        except Exception:
            pass
    if search:
        query["$or"] = [
            {"text": {"$regex": search, "$options": "i"}},
            {"author": {"$regex": search, "$options": "i"}},
        ]

    docs = list(reviews_col.find(query).sort("created_at", -1))

    restaurant_cache = {}
    result = []
    for d in docs:
        rid = str(d.get("restaurant_id", ""))
        if rid and rid not in restaurant_cache:
            r = restaurants_col.find_one({"_id": d["restaurant_id"]})
            restaurant_cache[rid] = r["name"] if r else "Неизвестный ресторан"

        # Конвертируем ВСЕ ObjectId поля в строки
        d["id"] = str(d.pop("_id"))
        d["restaurant_id"] = rid
        d["restaurant_name"] = restaurant_cache.get(rid, "")
        if "user_id" in d:
            d["user_id"] = str(d["user_id"])

        result.append(d)
    return result


@app.get("/api/restaurants/{restaurant_id}/reviews")
def get_reviews(restaurant_id: str):
    try:
        rid = ObjectId(restaurant_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid ID")
    docs = list(reviews_col.find({"restaurant_id": rid}).sort("created_at", -1))
    for d in docs:
        d["id"] = str(d.pop("_id"))
        d["restaurant_id"] = str(d["restaurant_id"])
        if "user_id" in d:
            d["user_id"] = str(d["user_id"])
    return docs


@app.post("/api/reviews", status_code=201)
def add_review(data: ReviewIn):
    # Если передан "__new__", создаём новый ресторан
    if data.restaurant_id == "__new__":
        if not data.new_restaurant_name:
            raise HTTPException(status_code=400, detail="Укажите название ресторана")
        new_rest = {
            "name": data.new_restaurant_name.strip(),
            "cuisine": (data.new_restaurant_cuisine or "").strip(),
            "tags": [],
            "address": {
                "city": (data.new_restaurant_city or "").strip(),
                "street": (data.new_restaurant_street or "").strip(),
            },
            "attributes": {"delivery": False, "outdoor_seating": False, "halal": False, "price_range": "$"},
            "stats": {"avg_rating": 0, "review_count": 0},
            "created_at": datetime.utcnow(),
        }
        res_result = restaurants_col.insert_one(new_rest)
        rid = res_result.inserted_id
    else:
        try:
            rid = ObjectId(data.restaurant_id)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid restaurant ID")
        restaurant = restaurants_col.find_one({"_id": rid})
        if not restaurant:
            raise HTTPException(status_code=404, detail="Restaurant not found")

    review = {
        "restaurant_id": rid,
        "author": data.author,
        "rating": data.rating,
        "text": data.text,
        "created_at": datetime.utcnow().isoformat(),
    }
    if data.user_id:
        try:
            review["user_id"] = ObjectId(data.user_id)
        except Exception:
            pass

    result = reviews_col.insert_one(review)

    # пересчёт среднего
    all_reviews = list(reviews_col.find({"restaurant_id": rid}))
    avg = round(sum(r["rating"] for r in all_reviews) / len(all_reviews), 1)
    restaurants_col.update_one({"_id": rid}, {"$set": {
        "stats.avg_rating": avg,
        "stats.review_count": len(all_reviews)
    }})

    review["id"] = str(result.inserted_id)
    review["restaurant_id"] = str(rid)
    review.pop("_id", None)
    review.pop("user_id", None)
    return review
