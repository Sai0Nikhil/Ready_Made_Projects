import os
import uuid
import logging
import smtplib
import random
from datetime import datetime, timedelta, date
from typing import List, Optional
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

import httpx
from dotenv import load_dotenv
load_dotenv()

from fastapi import FastAPI, Depends, HTTPException, status, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from bson import ObjectId

from database import get_db_collection
from ml_estimator import estimate_project_price, train_pricing_model

# --- LOGGING ---
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("FastAPIMain")

# --- CORS ---
ALLOWED_ORIGINS = [
    o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://localhost:5174,http://localhost:3000").split(",") if o.strip()
]

app = FastAPI(
    title="ReadyMade Projects API",
    description="Course/project marketplace with ML price estimation, negotiation, and delivery tracking.",
    version="3.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

# --- GLOBAL ERROR HANDLERS ---
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error(f"Unhandled exception: {exc}", exc_info=True)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})

@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})

# --- HEALTH CHECK ---
@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "version": app.version,
        "date": date.today().isoformat()
    }

# --- CONFIG (from .env, no hardcoded secrets) ---
ADMIN_DEFAULT_PASSWORD = os.getenv("ADMIN_DEFAULT_PASSWORD", "change-me-in-production")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@platform.com")
FRONTEND_CUSTOMER_URL = os.getenv("FRONTEND_CUSTOMER_URL", "http://localhost:5173")
FRONTEND_ADMIN_URL = os.getenv("FRONTEND_ADMIN_URL", "http://localhost:5174")

# Google OAuth Config
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")
GOOGLE_REDIRECT_URI = os.getenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/api/auth/callback")

# SMTP Configuration
SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")

EMAIL_LOG_FILE = os.path.join(os.path.dirname(__file__), "simulated_emails.log")

# --- INITIALIZATION EVENT ---
@app.on_event("startup")
def startup_event():
    logger.info("Starting up FastAPI application...")
    train_pricing_model()
    
    # Seed default admin user
    try:
        users_col = get_db_collection("users")
        admin_user = users_col.find_one({"email": "admin@platform.com"})
        if not admin_user:
            logger.info("Admin user not found. Seeding default admin account...")
            hashed_pwd = hash_password(ADMIN_DEFAULT_PASSWORD)
            users_col.insert_one({
                "email": "admin@platform.com",
                "name": "Administrator",
                "role": "admin",
                "password": hashed_pwd,
                "created_at": datetime.now().isoformat()
            })
            logger.info("Default admin account seeded. Change ADMIN_DEFAULT_PASSWORD in .env immediately.")
        else:
            logger.info("Admin user already exists in database.")
    except Exception as e:
        logger.error(f"Failed to seed default admin user: {e}")

# --- SMTP / EMAIL UTILS ---
def send_simulated_email(recipient: str, subject: str, message: str):
    log_entry = f"[{datetime.now().isoformat()}] TO: {recipient}\nSUBJECT: {subject}\nCONTENT:\n{message}\n{'-'*60}\n"
    logger.info(f"📧 [SIMULATED EMAIL] Logged to file for {recipient}")
    try:
        with open(EMAIL_LOG_FILE, "a", encoding="utf-8") as f:
            f.write(log_entry)
    except Exception as e:
        logger.error(f"Failed to log simulated email: {e}")

def send_email_notification(recipient: str, subject: str, body: str):
    if not SMTP_USER or not SMTP_PASSWORD:
        send_simulated_email(recipient, subject, body)
        return
        
    try:
        msg = MIMEMultipart()
        msg['From'] = SMTP_USER
        msg['To'] = recipient
        msg['Subject'] = subject
        msg.attach(MIMEText(body, 'plain', 'utf-8'))
        
        server = smtplib.SMTP(SMTP_HOST, SMTP_PORT)
        server.starttls()
        server.login(SMTP_USER, SMTP_PASSWORD)
        server.sendmail(SMTP_USER, recipient, msg.as_string())
        server.close()
        logger.info(f"📧 [SMTP EMAIL] Sent successfully to {recipient}")
    except Exception as e:
        logger.error(f"Failed to send SMTP email: {e}. Falling back to simulation logging.")
        send_simulated_email(recipient, subject, body)

# --- ID QUERY HELPERS ---
def get_id_filter(id_str: str):
    try:
        return {"$or": [{"_id": ObjectId(id_str)}, {"_id": id_str}]}
    except Exception:
        return {"_id": id_str}

def serialize_doc(doc):
    if not doc:
        return doc
    if isinstance(doc, list):
        return [serialize_doc(d) for d in doc]
    doc_copy = dict(doc)
    if "_id" in doc_copy:
        doc_copy["_id"] = str(doc_copy["_id"])
    return doc_copy

# --- NOTIFICATION HELPER ---
def create_in_app_notification(recipient: str, title: str, message: str):
    notif_col = get_db_collection("notifications")
    notif_col.insert_one({
        "recipient": recipient,
        "title": title,
        "message": message,
        "timestamp": datetime.now().isoformat(),
        "read": False
    })

# --- AUTH MIDDLEWARE DEPENDENCY ---
def get_current_user(request: Request):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization header"
        )
    token = auth_header.split(" ")[1]
    
    sessions_col = get_db_collection("sessions")
    session = sessions_col.find_one({"_id": token})
    if not session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has expired or is invalid"
        )
        
    expires_at = datetime.fromisoformat(session["expires_at"])
    if datetime.now() > expires_at:
        sessions_col.delete_one({"_id": token})
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has expired"
        )
        
    users_col = get_db_collection("users")
    user = users_col.find_one(get_id_filter(session["user_id"]))
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User associated with this session no longer exists"
        )
    return serialize_doc(user)

def get_admin_user(current_user=Depends(get_current_user)):
    if current_user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required"
        )
    return current_user

# --- PYDANTIC SCHEMAS ---
class CourseCreate(BaseModel):
    title: str
    description: str
    duration: str = "8 weeks"
    tags: List[str] = []

class ProjectFloat(BaseModel):
    title: str
    description: str
    category: str
    base_complexity: str = "medium"

class SpecsInput(BaseModel):
    colors: str
    color_type: str = "standard"
    features: List[str] = []
    num_features: int = 3
    num_pages: int = 5
    urgency: str = "standard"
    custom_requirements: str = ""

class ProjectRequestCreate(BaseModel):
    project_id: Optional[str] = None
    project_title: str
    customer_name: str
    customer_email: str
    specs: SpecsInput

class PriceEstimateInput(BaseModel):
    price: float

class RespondOfferInput(BaseModel):
    action: str # accept, reject, negotiate
    counter_price: Optional[float] = 0.0
    message: Optional[str] = ""

class AdhocEstimateInput(BaseModel):
    complexity: str
    num_features: int
    colors: str
    num_pages: int
    urgency: str

import hashlib
import secrets

def hash_password(password: str, salt: str = None) -> str:
    if not salt:
        salt = secrets.token_hex(16)
    key = hashlib.pbkdf2_hmac(
        'sha256', 
        password.encode('utf-8'), 
        salt.encode('utf-8'), 
        100000
    )
    return f"{salt}:{key.hex()}"

def verify_password(password: str, hashed_str: str) -> bool:
    try:
        if not hashed_str or ":" not in hashed_str:
            return False
        salt, key_hex = hashed_str.split(":")
        expected = hash_password(password, salt)
        return expected == hashed_str
    except Exception:
        return False

class UserSignUpInput(BaseModel):
    email: str
    password: str
    name: Optional[str] = ""
    role: str = "customer" # admin or customer

class UserLoginInput(BaseModel):
    email: str
    password: str

class ForgotPasswordInput(BaseModel):
    email: str

class ResetPasswordInput(BaseModel):
    email: str
    code: str
    new_password: str

# --- AUTH ENDPOINTS (EMAIL/PASSWORD & GOOGLE) ---

@app.post("/api/auth/signup")
def user_signup(payload: UserSignUpInput):
    email = payload.email.strip().lower()
    name = (payload.name or "").strip() or email.split("@")[0]
    role = payload.role.strip().lower()
    password = payload.password
    
    if not email or not password:
        raise HTTPException(status_code=400, detail="Email and password are required")
        
    if role not in ["admin", "customer"]:
        role = "customer"
        
    users_col = get_db_collection("users")
    existing_user = users_col.find_one({"email": email})
    if existing_user:
        raise HTTPException(status_code=400, detail="An account with this email already exists")
        
    hashed_pwd = hash_password(password)
    user_doc = {
        "email": email,
        "name": name,
        "role": role,
        "password": hashed_pwd,
        "created_at": datetime.now().isoformat()
    }
    res = users_col.insert_one(user_doc)
    user_id = str(res.inserted_id)
    
    # Create Session Token
    session_token = str(uuid.uuid4())
    sessions_col = get_db_collection("sessions")
    sessions_col.insert_one({
        "_id": session_token,
        "user_id": user_id,
        "created_at": datetime.now().isoformat(),
        "expires_at": (datetime.now() + timedelta(days=1)).isoformat()
    })
    
    return {
        "session_token": session_token,
        "role": role,
        "email": email,
        "name": name
    }

@app.post("/api/auth/login")
def user_login(payload: UserLoginInput):
    email = payload.email.strip().lower()
    password = payload.password
    
    users_col = get_db_collection("users")
    user = users_col.find_one({"email": email})
    if not user or not verify_password(password, user.get("password")):
        raise HTTPException(status_code=401, detail="Invalid email or password")
        
    user_id = str(user["_id"])
    
    # Create Session
    session_token = str(uuid.uuid4())
    sessions_col = get_db_collection("sessions")
    sessions_col.insert_one({
        "_id": session_token,
        "user_id": user_id,
        "created_at": datetime.now().isoformat(),
        "expires_at": (datetime.now() + timedelta(days=1)).isoformat()
    })
    
    return {
        "session_token": session_token,
        "role": user["role"],
        "email": user["email"],
        "name": user["name"]
    }

@app.post("/api/auth/forgot-password")
def forgot_password(payload: ForgotPasswordInput):
    email = payload.email.strip().lower()
    users_col = get_db_collection("users")
    user = users_col.find_one({"email": email})
    if not user:
        # Standard security practice: do not reveal email existence
        return {"message": "If the email is registered, a password reset code has been sent."}
        
    # Generate 6-digit code
    code = f"{random.randint(100000, 999999)}"
    expiry = datetime.now() + timedelta(minutes=15)
    
    # Store in password_resets collection
    resets_col = get_db_collection("password_resets")
    resets_col.delete_one({"email": email}) # Clear previous attempts
    resets_col.insert_one({
        "email": email,
        "code": code,
        "expires_at": expiry.isoformat()
    })
    
    # Send recovery email
    subject = "Password Reset Code - ReadyMade Projects"
    body = (
        f"Hello {user.get('name', 'User')},\n\n"
        f"You requested a password reset for your ReadyMade Projects account.\n"
        f"Your 6-digit recovery code is: {code}\n\n"
        f"This code will expire in 15 minutes.\n\n"
        f"If you did not request this, please ignore this email."
    )
    send_email_notification(email, subject, body)
    
    return {"message": "If the email is registered, a password reset code has been sent."}

@app.post("/api/auth/reset-password")
def reset_password(payload: ResetPasswordInput):
    email = payload.email.strip().lower()
    code = payload.code.strip()
    new_password = payload.new_password
    
    if len(new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long")
        
    resets_col = get_db_collection("password_resets")
    reset_record = resets_col.find_one({"email": email, "code": code})
    if not reset_record:
        raise HTTPException(status_code=400, detail="Invalid recovery code or email")
        
    expires_at = datetime.fromisoformat(reset_record["expires_at"])
    if datetime.now() > expires_at:
        resets_col.delete_one({"email": email})
        raise HTTPException(status_code=400, detail="Recovery code has expired. Please request a new one.")
        
    users_col = get_db_collection("users")
    user = users_col.find_one({"email": email})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    hashed_pwd = hash_password(new_password)
    users_col.update_one({"email": email}, {"$set": {"password": hashed_pwd}})
    
    # Clean up
    resets_col.delete_one({"email": email})
    
    return {"message": "Password reset successfully. You can now log in with your new password."}

@app.get("/api/auth/oauth/login")
def oauth_login(portal: str = "customer"):
    if not GOOGLE_CLIENT_ID:
        return {
            "use_mock": True,
            "message": "Google Client ID environment variables not configured. Please use Email Signup/Login."
        }
        
    authorization_url = (
        f"https://accounts.google.com/o/oauth2/v2/auth?"
        f"client_id={GOOGLE_CLIENT_ID}&"
        f"redirect_uri={GOOGLE_REDIRECT_URI}&"
        f"response_type=code&"
        f"scope=openid%20email%20profile&"
        f"state={portal}"
    )
    return {"use_mock": False, "url": authorization_url}

@app.get("/api/auth/callback")
async def oauth_callback(code: str, state: str = "customer"):
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        raise HTTPException(status_code=400, detail="OAuth credentials not configured on backend.")
        
    # Exchange code for Token
    token_url = "https://oauth2.googleapis.com/token"
    token_data = {
        "code": code,
        "client_id": GOOGLE_CLIENT_ID,
        "client_secret": GOOGLE_CLIENT_SECRET,
        "redirect_uri": GOOGLE_REDIRECT_URI,
        "grant_type": "authorization_code"
    }
    
    async with httpx.AsyncClient() as client:
        try:
            token_res = await client.post(token_url, data=token_data)
            token_json = token_res.json()
            if "access_token" not in token_json:
                raise HTTPException(status_code=400, detail=f"Failed to fetch access token: {token_json}")
                
            access_token = token_json["access_token"]
            
            # Fetch user details
            user_info_res = await client.get(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {access_token}"}
            )
            user_info = user_info_res.json()
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Failed in Google OAuth exchange: {e}")
            
    email = user_info.get("email", "").strip().lower()
    name = user_info.get("name", "Google User").strip()
    
    if not email:
        raise HTTPException(status_code=400, detail="Google authentication did not return email.")
        
    # Resolve role based on configured admin email
    role = "customer"
    if email == ADMIN_EMAIL.lower():
        role = "admin"
        
    users_col = get_db_collection("users")
    user = users_col.find_one({"email": email})
    if not user:
        user_doc = {
            "email": email,
            "name": name,
            "role": role,
            "created_at": datetime.now().isoformat()
        }
        res = users_col.insert_one(user_doc)
        user_id = str(res.inserted_id)
    else:
        user_id = str(user["_id"])
        users_col.update_one({"_id": user["_id"]}, {"$set": {"name": name, "role": role}})
        
    # Generate Session
    session_token = str(uuid.uuid4())
    sessions_col = get_db_collection("sessions")
    sessions_col.insert_one({
        "_id": session_token,
        "user_id": user_id,
        "created_at": datetime.now().isoformat(),
        "expires_at": (datetime.now() + timedelta(days=1)).isoformat()
    })
    
    # Redirect back to matching portal
    if state == "customer":
        frontend_host = FRONTEND_CUSTOMER_URL
    else:
        frontend_host = FRONTEND_ADMIN_URL
    redirect_url = f"{frontend_host}/auth-callback?token={session_token}&role={role}&email={email}&name={name}"
    
    from fastapi.responses import RedirectResponse
    return RedirectResponse(url=redirect_url)

@app.get("/api/auth/session")
def get_session(current_user=Depends(get_current_user)):
    return current_user

@app.get("/api/auth/me")
def get_me(current_user=Depends(get_current_user)):
    return current_user

@app.post("/api/auth/logout")
def logout(request: Request):
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.split(" ")[1]
        sessions_col = get_db_collection("sessions")
        sessions_col.delete_one({"_id": token})
    return {"message": "Logged out successfully"}

# --- COURSES ENDPOINTS ---

@app.get("/api/courses")
def get_courses():
    courses_col = get_db_collection("courses")
    return serialize_doc(list(courses_col.find()))

@app.post("/api/courses", status_code=201)
def add_course(payload: CourseCreate, admin=Depends(get_admin_user)):
    courses_col = get_db_collection("courses")
    course_doc = {
        "title": payload.title,
        "description": payload.description,
        "duration": payload.duration,
        "tags": payload.tags
    }
    res = courses_col.insert_one(course_doc)
    return {"message": "Course added successfully", "id": str(res.inserted_id)}

@app.delete("/api/courses/{course_id}")
def delete_course(course_id: str, admin=Depends(get_admin_user)):
    courses_col = get_db_collection("courses")
    res = courses_col.delete_one(get_id_filter(course_id))
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Course not found")
    return {"message": "Course deleted successfully"}

# --- PROJECTS ENDPOINTS ---

@app.get("/api/projects")
def get_projects():
    projects_col = get_db_collection("projects")
    return serialize_doc(list(projects_col.find()))

@app.post("/api/projects", status_code=201)
def float_project(payload: ProjectFloat, admin=Depends(get_admin_user)):
    projects_col = get_db_collection("projects")
    project_doc = {
        "title": payload.title,
        "description": payload.description,
        "category": payload.category,
        "base_complexity": payload.base_complexity
    }
    res = projects_col.insert_one(project_doc)
    return {"message": "Project floated successfully", "id": str(res.inserted_id)}

@app.delete("/api/projects/{project_id}")
def delete_project(project_id: str, admin=Depends(get_admin_user)):
    projects_col = get_db_collection("projects")
    res = projects_col.delete_one(get_id_filter(project_id))
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"message": "Project template deleted successfully"}

# --- PRICE ESTIMATOR ROUTE ---

@app.post("/api/estimate")
def get_ml_estimate(payload: AdhocEstimateInput, current_user=Depends(get_current_user)):
    price = estimate_project_price(
        complexity=payload.complexity,
        num_features=payload.num_features,
        colors=payload.colors,
        num_pages=payload.num_pages,
        urgency=payload.urgency
    )
    return {"estimated_price": price}

# --- PROJECT REQUESTS ENDPOINTS ---

@app.get("/api/requests")
def get_requests(current_user=Depends(get_current_user)):
    requests_col = get_db_collection("requests")
    # Admins see everything, customers only see their email-matching entries
    if current_user.get("role") == "admin":
        return serialize_doc(list(requests_col.find()))
    else:
        return serialize_doc(list(requests_col.find({"customer_email": current_user["email"]})))

@app.get("/api/requests/{request_id}")
def get_request_by_id(request_id: str, current_user=Depends(get_current_user)):
    requests_col = get_db_collection("requests")
    req = requests_col.find_one(get_id_filter(request_id))
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
        
    # Validate authorization
    if current_user.get("role") != "admin" and req.get("customer_email") != current_user["email"]:
        raise HTTPException(status_code=403, detail="Not authorized to inspect this request")
        
    return serialize_doc(req)

@app.post("/api/requests", status_code=201)
def submit_project_request(payload: ProjectRequestCreate, current_user=Depends(get_current_user)):
    # Calculate estimation via RandomForest model
    complexity = "medium"
    if payload.project_id:
        proj_col = get_db_collection("projects")
        proj = proj_col.find_one(get_id_filter(payload.project_id))
        if proj:
            complexity = proj.get("base_complexity", "medium")
            
    ml_price = estimate_project_price(
        complexity=complexity,
        num_features=payload.specs.num_features,
        colors=payload.specs.color_type,
        num_pages=payload.specs.num_pages,
        urgency=payload.specs.urgency
    )
    
    req_dict = {
        "project_id": payload.project_id,
        "project_title": payload.project_title,
        "customer_name": payload.customer_name,
        "customer_email": payload.customer_email,
        "specs": {
            "colors": payload.specs.colors,
            "color_type": payload.specs.color_type,
            "features": payload.specs.features,
            "num_features": payload.specs.num_features,
            "num_pages": payload.specs.num_pages,
            "urgency": payload.specs.urgency,
            "custom_requirements": payload.specs.custom_requirements
        },
        "ml_estimated_price": ml_price,
        "admin_final_price": 0.0,
        "status": "requested",
        "created_at": datetime.now().isoformat()
    }
    
    requests_col = get_db_collection("requests")
    res = requests_col.insert_one(req_dict)
    req_id = str(res.inserted_id)
    
    # Create notification for admin
    create_in_app_notification(
        recipient="admin",
        title="New Project Request",
        message=f"Customer '{payload.customer_name}' ({payload.customer_email}) requested project '{payload.project_title}'."
    )
    
    # Send SMTP email to Admin
    email_body = (
        f"Hello Admin,\n\n"
        f"A new project request has been submitted by {payload.customer_name} ({payload.customer_email}).\n"
        f"Project: {payload.project_title}\n"
        f"Specs:\n"
        f"  - Colors: {payload.specs.colors}\n"
        f"  - Pages: {payload.specs.num_pages}\n"
        f"  - Features: {', '.join(payload.specs.features)} ({payload.specs.num_features} total)\n"
        f"  - Urgency: {payload.specs.urgency}\n"
        f"  - Custom notes: {payload.specs.custom_requirements}\n\n"
        f"RandomForest Suggested Price: ₹{ml_price:.2f}\n\n"
        f"Please check the admin control panel to submit your final price bid."
    )
    send_email_notification("admin@platform.com", f"New Project Request: {payload.project_title}", email_body)
    
    return {"message": "Project request submitted", "id": req_id, "ml_estimated_price": ml_price}

@app.post("/api/requests/{request_id}/estimate")
def send_final_price_estimate(request_id: str, payload: PriceEstimateInput, admin=Depends(get_admin_user)):
    requests_col = get_db_collection("requests")
    req = requests_col.find_one(get_id_filter(request_id))
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
        
    requests_col.update_one(
        get_id_filter(request_id),
        {"$set": {"admin_final_price": float(payload.price), "status": "offered"}}
    )
    
    # Notify customer
    create_in_app_notification(
        recipient=req["customer_email"],
        title="Price Estimate Received",
        message=f"The admin has proposed a final price of ₹{payload.price:.2f} for your project '{req['project_title']}'."
    )
    
    # SMTP email to customer
    email_body = (
        f"Hello {req['customer_name']},\n\n"
        f"The admin has proposed a final price of ₹{payload.price:.2f} for your project '{req['project_title']}'.\n\n"
        f"Please go to your dashboard to review, accept, or counter-offer/negotiate this price."
    )
    send_email_notification(req["customer_email"], f"Price Proposed: {req['project_title']}", email_body)
    
    return {"message": "Price estimate updated and sent to customer"}

@app.post("/api/requests/{request_id}/respond")
def respond_to_estimate(request_id: str, payload: RespondOfferInput, current_user=Depends(get_current_user)):
    requests_col = get_db_collection("requests")
    req = requests_col.find_one(get_id_filter(request_id))
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
        
    # User validation
    if req["customer_email"] != current_user["email"]:
        raise HTTPException(status_code=403, detail="Not authorized to respond to this request")
        
    action = payload.action.lower()
    if action not in ["accept", "reject", "negotiate"]:
        raise HTTPException(status_code=400, detail="Invalid action")
        
    if action == "accept":
        new_status = "approved"
        update_data = {"status": new_status}
        notify_msg = f"Customer '{req['customer_name']}' accepted the estimate of ₹{req['admin_final_price']:.2f}."
        email_body = (
            f"Hello Admin,\n\n"
            f"Customer {req['customer_name']} accepted the estimate of ₹{req['admin_final_price']:.2f} for '{req['project_title']}'.\n\n"
            f"Please verify their payment and click 'Verify & Start Project' in your admin panel."
        )
    elif action == "reject":
        new_status = "rejected"
        update_data = {"status": new_status}
        notify_msg = f"Customer '{req['customer_name']}' rejected the estimate of ₹{req['admin_final_price']:.2f}."
        email_body = (
            f"Hello Admin,\n\n"
            f"Customer {req['customer_name']} rejected the estimate of ₹{req['admin_final_price']:.2f} for '{req['project_title']}'."
        )
    else: # negotiate
        new_status = "negotiating"
        update_data = {
            "status": new_status,
            "counter_price": float(payload.counter_price),
            "negotiation_message": payload.message
        }
        notify_msg = f"Customer '{req['customer_name']}' wants to negotiate. Counter Offer: ₹{payload.counter_price:.2f}. Message: {payload.message}"
        email_body = (
            f"Hello Admin,\n\n"
            f"Customer {req['customer_name']} proposed a counter price of ₹{payload.counter_price:.2f} for '{req['project_title']}'.\n"
            f"Message: {payload.message}\n\n"
            f"Go to your Admin dashboard to send a revised price estimate."
        )
        
    requests_col.update_one(get_id_filter(request_id), {"$set": update_data})
    
    # Notify admin
    create_in_app_notification(
        recipient="admin",
        title=f"Offer Response - {new_status.capitalize()}",
        message=notify_msg
    )
    
    # Send SMTP email to Admin
    send_email_notification("admin@platform.com", f"Offer Response: {req['project_title']}", email_body)
    
    return {"message": f"Response recorded as {new_status}"}

@app.post("/api/requests/{request_id}/start")
def start_project_development(request_id: str, admin=Depends(get_admin_user)):
    requests_col = get_db_collection("requests")
    req = requests_col.find_one(get_id_filter(request_id))
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
        
    if req["status"] != "approved":
        raise HTTPException(status_code=400, detail="Cannot start project before customer approval/payment.")
        
    started_at = datetime.now()
    due_at = started_at + timedelta(days=3)
    
    requests_col.update_one(
        get_id_filter(request_id),
        {
            "$set": {
                "status": "started",
                "started_at": started_at.isoformat(),
                "delivery_due_at": due_at.isoformat()
            }
        }
    )
    
    # Notify customer
    create_in_app_notification(
        recipient=req["customer_email"],
        title="Project Development Started!",
        message=f"Work has started on your project '{req['project_title']}'. Delivery due: {due_at.strftime('%Y-%m-%d %H:%M')}."
    )
    
    # SMTP email to customer
    email_body = (
        f"Hello {req['customer_name']},\n\n"
        f"Great news! Your payment has been verified, and we have started working on your project '{req['project_title']}'.\n\n"
        f"Estimated Delivery Time: {due_at.strftime('%A, %b %d, %Y %I:%M %p')}\n\n"
        f"You can track the progress and timeline live from your dashboard."
    )
    send_email_notification(req["customer_email"], f"Development Started: {req['project_title']}", email_body)
    
    return {"message": "Project development started", "delivery_due_at": due_at.isoformat()}

@app.post("/api/requests/{request_id}/deliver")
def deliver_project(request_id: str, admin=Depends(get_admin_user)):
    requests_col = get_db_collection("requests")
    req = requests_col.find_one(get_id_filter(request_id))
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
        
    delivered_at = datetime.now()
    requests_col.update_one(
        get_id_filter(request_id),
        {"$set": {"status": "delivered", "delivered_at": delivered_at.isoformat()}}
    )
    
    # Notify customer
    create_in_app_notification(
        recipient=req["customer_email"],
        title="Project Delivered!",
        message=f"Your project '{req['project_title']}' has been delivered!"
    )
    
    # SMTP email to customer
    email_body = (
        f"Hello {req['customer_name']},\n\n"
        f"We are thrilled to announce that your project '{req['project_title']}' has been completed and delivered!\n\n"
        f"Please check your dashboard to review details."
    )
    send_email_notification(req["customer_email"], f"Project Delivered: {req['project_title']}", email_body)
    
    return {"message": "Project marked as delivered"}

# --- NOTIFICATIONS ENDPOINTS ---

@app.get("/api/notifications")
def get_notifications(recipient: str = "admin", current_user=Depends(get_current_user)):
    notif_col = get_db_collection("notifications")
    all_notifs = list(notif_col.find({"recipient": recipient}))
    all_notifs.sort(key=lambda x: x.get("timestamp", ""), reverse=True)
    return serialize_doc(all_notifs[:50])

@app.post("/api/notifications/{notif_id}/read")
def read_notification(notif_id: str, current_user=Depends(get_current_user)):
    notif_col = get_db_collection("notifications")
    res = notif_col.update_one(get_id_filter(notif_id), {"$set": {"read": True}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"message": "Notification marked as read"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
