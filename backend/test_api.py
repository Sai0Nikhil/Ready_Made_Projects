import urllib.request
import json
import os
import time

API_URL = os.getenv("API_URL", "http://127.0.0.1:8000/api")

token = None
admin_token = None

# Admin actions use the seeded admin account; signup no longer accepts a role
# (mass assignment is ignored server-side), so an admin cannot be self-created.
admin_email = os.getenv("ADMIN_EMAIL", "admin@platform.com")
admin_password = os.getenv("ADMIN_DEFAULT_PASSWORD", "change-me-in-production")

# Generate unique emails to avoid database signup conflicts
ts = int(time.time())
customer_email = f"customer_{ts}@domain.com"

def make_request(path, data=None, method="GET", use_admin=False):
    url = f"{API_URL}{path}"
    req_data = json.dumps(data).encode("utf-8") if data else None
    
    headers = {}
    if data:
        headers["Content-Type"] = "application/json"
        
    current_token = admin_token if use_admin else token
    if current_token:
        headers["Authorization"] = f"Bearer {current_token}"
        
    req = urllib.request.Request(url, data=req_data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req) as res:
            return json.loads(res.read().decode("utf-8")), res.status
    except Exception as e:
        if hasattr(e, 'read'):
            err_body = e.read().decode('utf-8')
            print(f"HTTP Error details: {err_body}")
        print(f"Error on {method} {path}: {e}")
        return None, getattr(e, 'code', 500)

def test_flow():
    global token, admin_token
    # This is a live smoke test: it needs a running backend. Skip under pytest
    # when no server is reachable instead of failing the suite.
    try:
        with urllib.request.urlopen(f"{API_URL}/health", timeout=3):
            pass
    except Exception:
        try:
            import pytest
        except ImportError:
            print(f"SKIP: no live server at {API_URL}; start the backend to run this flow test.")
            return
        pytest.skip(f"requires a live server at {API_URL}")
    print("--- Running Backend API Flow Tests ---")
    
    # 0. Sign In / Sign Up to acquire session tokens
    print("\n0. Testing: Sign In / Sign Up authentication flow")
    
    # Admin Login (seeded account; signup cannot grant the admin role)
    admin_payload = {
        "email": admin_email,
        "password": admin_password
    }
    res, code = make_request("/auth/login", admin_payload, "POST")
    assert code == 200
    admin_token = res["session_token"]
    print(f"SUCCESS: Admin logged in. Token: {admin_token}")

    # Try Customer Login
    customer_payload = {
        "email": customer_email,
        "password": "customerpassword123"
    }
    res, code = make_request("/auth/login", customer_payload, "POST")
    if code != 200:
        # If user does not exist, sign up (201 Created on success)
        signup_payload = {
            "email": customer_email,
            "password": "customerpassword123",
            "name": "John Doe"
        }
        res, code = make_request("/auth/signup", signup_payload, "POST")
        assert code == 201
        
    token = res["session_token"]
    print(f"SUCCESS: Customer logged in. Token: {token}")
    
    # 1. Add course
    print("\n1. Testing: Add course")
    course_data = {
        "title": "Machine Learning Core",
        "description": "Comprehensive course on neural networks and classical algorithms.",
        "duration": "10 weeks",
        "tags": ["AI", "Python"]
    }
    res, code = make_request("/courses", course_data, "POST", use_admin=True)
    assert code == 201
    course_id = res["id"]
    print(f"SUCCESS: Added course with ID: {course_id}")
    
    # 2. Get courses
    print("\n2. Testing: Get courses list")
    res, code = make_request("/courses")
    assert code == 200
    courses = res["data"]["items"]
    assert len(courses) >= 1
    print(f"SUCCESS: Got {len(courses)} course(s). First course: {courses[0]['title']}")
    
    # 3. Float project
    print("\n3. Testing: Float project baseline")
    proj_data = {
        "title": "Predictive Sales Model",
        "description": "Train linear models on store sales historical data.",
        "category": "Machine Learning",
        "base_complexity": "medium"
    }
    res, code = make_request("/projects", proj_data, "POST", use_admin=True)
    assert code == 201
    proj_id = res["id"]
    print(f"SUCCESS: Floated project with ID: {proj_id}")
    
    # 4. Ad-hoc Pricing estimate
    print("\n4. Testing: Ad-hoc RandomForest pricing estimator")
    estimate_data = {
        "complexity": "medium",
        "num_features": 5,
        "colors": "custom",
        "num_pages": 4,
        "urgency": "urgent",
        "color_type": "custom"
    }
    res, code = make_request("/estimate", estimate_data, "POST")
    assert code == 200
    estimated_val = res["estimated_price"]
    print(f"SUCCESS: Estimated price: Rs. {estimated_val}")
    
    # 5. Customer submits project request
    print("\n5. Testing: Customer project request")
    req_payload = {
        "project_id": proj_id,
        "project_title": "Custom Predictive Sales Model",
        "customer_name": "John Doe",
        "customer_email": customer_email,
        "specs": {
            "colors": "Coral pink and gold highlights",
            "color_type": "custom",
            "features": ["User Authentication", "Plotly Charts", "Data Export"],
            "num_features": 3,
            "num_pages": 4,
            "urgency": "urgent",
            "custom_requirements": "Please deploy to cloud as well."
        }
    }
    res, code = make_request("/requests", req_payload, "POST")
    assert code == 201
    request_id = res["id"]
    ml_price_val = res["ml_estimated_price"]
    print(f"SUCCESS: Requested project. Request ID: {request_id}, ML Price: Rs. {ml_price_val}")
    
    # 6. Admin proposed price
    print("\n6. Testing: Admin proposed price offer")
    offer_payload = {
        "price": ml_price_val + 50.0
    }
    res, code = make_request(f"/requests/{request_id}/estimate", offer_payload, "POST", use_admin=True)
    assert code == 200
    print("SUCCESS: Admin proposed price sent.")
    
    # 6.5. Customer negotiates
    print("\n6.5. Testing: Customer negotiates price counter-offer")
    negotiate_payload = {
        "action": "negotiate",
        "counter_price": ml_price_val - 100.0,
        "message": f"My budget is closer to Rs. {ml_price_val - 100.0}."
    }
    res, code = make_request(f"/requests/{request_id}/respond", negotiate_payload, "POST")
    assert code == 200
    print("SUCCESS: Customer counter-offer sent.")

    # 6.6. Admin sends revised bid
    print("\n6.6. Testing: Admin sends revised price offer")
    revised_payload = {
        "price": ml_price_val - 50.0
    }
    res, code = make_request(f"/requests/{request_id}/estimate", revised_payload, "POST", use_admin=True)
    assert code == 200
    print("SUCCESS: Admin revised proposed price sent.")
    
    # 7. Customer responds (accept)
    print("\n7. Testing: Customer accept price offer")
    res, code = make_request(f"/requests/{request_id}/respond", {"action": "accept"}, "POST")
    assert code == 200
    print("SUCCESS: Customer accepted price offer.")
    
    # 8. Admin starts project
    print("\n8. Testing: Admin starts project development")
    res, code = make_request(f"/requests/{request_id}/start", method="POST", use_admin=True)
    assert code == 200
    due_at = res["delivery_due_at"]
    print(f"SUCCESS: Project development started. Due date: {due_at}")
    
    # 9. Admin delivers project
    print("\n9. Testing: Admin delivers project")
    res, code = make_request(f"/requests/{request_id}/deliver", method="POST", use_admin=True)
    assert code == 200
    print("SUCCESS: Project marked as delivered.")
    
    # 10. Check notifications
    print("\n10. Testing: Fetch user notifications")
    res, code = make_request(f"/notifications?recipient={customer_email}")
    assert code == 200
    notifications = res["data"]["items"]
    print(f"SUCCESS: Found {len(notifications)} customer notification(s). Last notification: '{notifications[0]['title']}'")
    
    print("\n*** ALL BACKEND FLOW TESTS PASSED SUCCESSFULLY! ***")

if __name__ == "__main__":
    test_flow()
