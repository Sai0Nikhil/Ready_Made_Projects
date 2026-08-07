from __future__ import annotations

import logging

from ml_estimator import estimate_project_price, train_pricing_model


class PricingService:
    def __init__(self):
        self.logger = logging.getLogger("backend.pricing")
        self._trained = False

    def warm_up(self):
        if not self._trained:
            train_pricing_model()
            self._trained = True

    def estimate(self, complexity: str, num_features: int, colors: str, num_pages: int, urgency: str, color_type: str = "standard") -> float:
        self.warm_up()
        return estimate_project_price(complexity, num_features, colors, num_pages, urgency, color_type=color_type)
