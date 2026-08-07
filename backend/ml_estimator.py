import logging
import random

logger = logging.getLogger("MLEstimator")

class DecisionTreeRegressor:
    def __init__(self, max_depth=5, min_samples_split=2):
        self.max_depth = max_depth
        self.min_samples_split = min_samples_split
        self.feature = None
        self.threshold = None
        self.left = None
        self.right = None
        self.value = None

    def fit(self, X, y, depth=0):
        n_samples = len(X)
        if n_samples == 0:
            self.value = 0.0
            return self

        # Calculate average value at this node
        self.value = sum(y) / n_samples

        # Stop criteria
        if depth >= self.max_depth or n_samples < self.min_samples_split:
            return self

        # Find best split
        best_mse = float("inf")
        best_split = None
        
        # Select a random subset of features to inspect (standard for Random Forests)
        features = ["complexity", "num_features", "color_type", "num_pages", "urgency"]
        random.shuffle(features)
        selected_features = features[:max(2, len(features) // 2)]

        for feat in selected_features:
            # Find unique values to test splits
            values = set(sample[feat] for sample in X)
            if len(values) <= 1:
                continue

            for val in values:
                # Split indices
                left_idx = [i for i, sample in enumerate(X) if sample[feat] <= val]
                right_idx = [i for i, sample in enumerate(X) if sample[feat] > val]

                if not left_idx or not right_idx:
                    continue

                left_y = [y[i] for i in left_idx]
                right_y = [y[i] for i in right_idx]

                # Calculate variance (Mean Squared Error)
                left_mean = sum(left_y) / len(left_y)
                right_mean = sum(right_y) / len(right_y)

                left_var = sum((val - left_mean) ** 2 for val in left_y)
                right_var = sum((val - right_mean) ** 2 for val in right_y)
                total_mse = left_var + right_var

                if total_mse < best_mse:
                    best_mse = total_mse
                    best_split = (feat, val, left_idx, right_idx)

        # Apply split if one was found
        if best_split:
            feat, val, left_idx, right_idx = best_split
            self.feature = feat
            self.threshold = val

            left_X = [X[i] for i in left_idx]
            left_y = [y[i] for i in left_idx]
            right_X = [X[i] for i in right_idx]
            right_y = [y[i] for i in right_idx]

            self.left = DecisionTreeRegressor(self.max_depth, self.min_samples_split).fit(left_X, left_y, depth + 1)
            self.right = DecisionTreeRegressor(self.max_depth, self.min_samples_split).fit(right_X, right_y, depth + 1)

        return self

    def predict_one(self, sample):
        if self.feature is None:
            return self.value
        
        val = sample.get(self.feature)
        if val <= self.threshold:
            return self.left.predict_one(sample)
        else:
            return self.right.predict_one(sample)


class PurePythonRandomForestRegressor:
    def __init__(self, n_estimators=10, max_depth=5):
        self.n_estimators = n_estimators
        self.max_depth = max_depth
        self.trees = []

    def fit(self, X, y):
        self.trees = []
        n_samples = len(X)
        
        for i in range(self.n_estimators):
            # Bootstrap sample (random sample with replacement)
            bootstrap_idx = [random.randint(0, n_samples - 1) for _ in range(n_samples)]
            boot_X = [X[idx] for idx in bootstrap_idx]
            boot_y = [y[idx] for idx in bootstrap_idx]
            
            tree = DecisionTreeRegressor(max_depth=self.max_depth)
            tree.fit(boot_X, boot_y)
            self.trees.append(tree)
            
        return self

    def predict(self, sample):
        predictions = [tree.predict_one(sample) for tree in self.trees]
        return sum(predictions) / len(predictions)


# Global RF Instance
rf_model = None

def train_pricing_model():
    global rf_model
    logger.info("Initializing Pure-Python RandomForest price prediction dataset...")
    
    random.seed(42)
    n_samples = 200
    
    X_dummy = []
    y_dummy = []
    
    for _ in range(n_samples):
        # Generate random specs
        complexity_val = random.choice([1, 2, 3]) # 1=low, 2=medium, 3=high
        num_features_val = random.randint(1, 15)
        color_type_val = random.choice([0, 1]) # 0=standard, 1=custom
        num_pages_val = random.randint(1, 10)
        urgency_val = random.choice([0, 1]) # 0=standard, 1=urgent
        
        # Base pricing formula + noise
        base_rate = 300.0
        price = (
            base_rate + 
            (complexity_val * 250.0) + 
            (num_features_val * 80.0) + 
            (color_type_val * 150.0) + 
            (num_pages_val * 120.0) + 
            (urgency_val * 200.0)
        )
        
        # Add random variation (noise)
        noise = random.gauss(0, 35)
        price = max(300.0, price + noise)
        
        X_dummy.append({
            "complexity": complexity_val,
            "num_features": num_features_val,
            "color_type": color_type_val,
            "num_pages": num_pages_val,
            "urgency": urgency_val
        })
        y_dummy.append(price)
        
    logger.info("Fitting Pure Python RandomForest Regressor ensemble...")
    rf_model = PurePythonRandomForestRegressor(n_estimators=12, max_depth=6)
    rf_model.fit(X_dummy, y_dummy)
    logger.info("Pure Python RandomForest Regressor model trained successfully.")

def estimate_project_price(complexity: str, num_features: int, colors: str, num_pages: int, urgency: str, color_type: str = "standard") -> float:
    global rf_model
    if rf_model is None:
        logger.warning("Pricing model not trained, performing fallback training.")
        train_pricing_model()
        
    # Map input values to model features
    comp_map = {"low": 1, "medium": 2, "high": 3}
    comp_val = comp_map.get(str(complexity).lower(), 2)
    
    feat_val = int(num_features)
    if str(color_type).lower() in ("custom", "premium"):
        color_val = 1
    elif str(color_type).lower() == "standard":
        color_val = 0
    else:
        color_val = 1 if "custom" in str(colors).lower() or "premium" in str(colors).lower() else 0
    pages_val = int(num_pages)
    urgency_val = 1 if str(urgency).lower() == "urgent" else 0
    
    sample = {
        "complexity": comp_val,
        "num_features": feat_val,
        "color_type": color_val,
        "num_pages": pages_val,
        "urgency": urgency_val
    }
    
    prediction = rf_model.predict(sample)
    return round(float(prediction), 2)
