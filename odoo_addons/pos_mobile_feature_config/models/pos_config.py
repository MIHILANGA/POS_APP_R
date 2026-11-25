# -*- coding: utf-8 -*-
from odoo import models, fields, api

class PosConfig(models.Model):
    _inherit = 'pos.config'

    # =========================================================
    # 📱 Product Screen Features
    # =========================================================
    app_show_sales_target = fields.Boolean(
        string="Show Sales Targets (🎯)",
        default=True,
        help="Display the Sales Targets & Achievement button on the mobile Product Screen."
    )
    app_show_basic_stock_report = fields.Boolean(
        string="Show Basic Stock Report (Bluetooth)",
        default=True,
        help="Display the Print Basic Stock Report (Bluetooth) button in the Close Register modal."
    )
    app_show_advanced_stock_report = fields.Boolean(
        string="Show Advanced Stock Report (Bluetooth)",
        default=True,
        help="Display the Print Advanced Stock Report (Bluetooth) button in the Close Register modal."
    )

    # =========================================================
    # ⏰ Register Closing Controls
    # =========================================================
    app_enable_close_time_restriction = fields.Boolean(
        string="Restrict Earliest Closing Time",
        default=False,
        help="If enabled, cashier cannot close register before the specified time."
    )
    app_earliest_close_time = fields.Float(
        string="Earliest Allowed Closing Time",
        default=17.0,
        help="Earliest allowed hour to close register (e.g., 17.0 = 17:00 / 5:00 PM, 18.5 = 18:30 / 6:30 PM)."
    )

    # =========================================================
    # 🛒 Cart / Order Line Controls
    # =========================================================
    app_allow_free_issue = fields.Boolean(
        string="Allow Free Issue",
        default=True,
        help="Enable Free Issue promotional button in the Cart / Order Line Screen."
    )
    app_allow_item_refund = fields.Boolean(
        string="Allow Item Refund",
        default=True,
        help="Allow Item Refund in the Order Line dropdown menu."
    )
    app_allow_cash_refund = fields.Boolean(
        string="Allow Cash Refund",
        default=True,
        help="Allow Cash Refund in the Order Line dropdown menu."
    )
    app_allow_remove_item = fields.Boolean(
        string="Allow Remove Item",
        default=True,
        help="Allow deleting / removing item lines from current order."
    )

    # =========================================================
    # 📋 Product Screen Action Menu Items
    # =========================================================
    app_show_payments_preview = fields.Boolean(
        string="Show Payments Preview",
        default=True,
        help="Show Payments Preview in the Product Screen action menu."
    )
    app_show_orders_list = fields.Boolean(
        string="Show Orders List",
        default=True,
        help="Show Orders in the Product Screen action menu."
    )
    app_show_direct_payment = fields.Boolean(
        string="Show Direct Payment",
        default=True,
        help="Show Direct Payment in the Product Screen action menu."
    )
    app_show_payment_history = fields.Boolean(
        string="Show Payment History",
        default=True,
        help="Show Payment History in the Product Screen action menu."
    )
    app_show_cheque_payments = fields.Boolean(
        string="Show Cheque Payments",
        default=True,
        help="Show Cheque Payments in the Product Screen action menu."
    )
    app_show_customer_outstanding = fields.Boolean(
        string="Show Customer Outstanding",
        default=True,
        help="Show Customer Outstanding in the Product Screen action menu."
    )
    app_show_customer_not_visit = fields.Boolean(
        string="Show Customer Not Visit",
        default=True,
        help="Show Customer Not Visit in the Product Screen action menu."
    )
    app_show_update_customer = fields.Boolean(
        string="Show Update Customer Details",
        default=True,
        help="Show Update Customer Details in the Product Screen action menu."
    )

    # =========================================================
    # 📍 Customer Creation & Geolocation Controls
    # =========================================================
    app_allow_create_customer = fields.Boolean(
        string="Allow Create Customer",
        default=True,
        help="Allow creating new customers directly from the mobile app."
    )
    app_enable_customer_creation_geolocation = fields.Boolean(
        string="Enable Geolocation on Customer Creation",
        default=True,
        help="Capture GPS latitude and longitude coordinates when creating a new customer from the mobile app."
    )
    app_require_customer_creation_geolocation = fields.Boolean(
        string="Require Mandatory Geolocation on Customer Creation",
        default=False,
        help="If enabled, cashier/agent cannot save a new customer without capturing their GPS location."
    )
    app_check_customer_selection_geolocation = fields.Boolean(
        string="Check Geolocation on Customer Selection",
        default=True,
        help="Verify and log GPS location when selecting a customer for order taking or visits."
    )
    app_validate_customer_distance = fields.Boolean(
        string="Validate Distance to Customer Location",
        default=True,
        help="If enabled, checks whether current device location matches customer registered coordinates."
    )
    app_max_customer_distance_meters = fields.Float(
        string="Max Allowed Distance (Meters)",
        default=50.0,
        help="Maximum allowed radius in meters between current GPS location and customer location."
    )

    @api.model
    def get_mobile_app_config(self, config_id):
        """Returns the mobile feature configuration dictionary for a given POS config."""
        if isinstance(config_id, (list, tuple)):
            config_id = config_id[0] if config_id else 0
        try:
            config_id = int(config_id)
        except (ValueError, TypeError):
            config_id = 0

        config = self.browse(config_id)
        if not config.exists():
            return {}
        return {
            'id': config.id,
            'name': config.name,
            # Product Screen
            'app_show_sales_target': config.app_show_sales_target,
            'app_show_basic_stock_report': config.app_show_basic_stock_report,
            'app_show_advanced_stock_report': config.app_show_advanced_stock_report,
            # Register Closing
            'app_enable_close_time_restriction': config.app_enable_close_time_restriction,
            'app_earliest_close_time': config.app_earliest_close_time,
            # Cart / Order Lines
            'app_allow_free_issue': config.app_allow_free_issue,
            'app_allow_item_refund': config.app_allow_item_refund,
            'app_allow_cash_refund': config.app_allow_cash_refund,
            'app_allow_remove_item': config.app_allow_remove_item,
            # Action Menu
            'app_show_payments_preview': config.app_show_payments_preview,
            'app_show_orders_list': config.app_show_orders_list,
            'app_show_direct_payment': config.app_show_direct_payment,
            'app_show_payment_history': config.app_show_payment_history,
            'app_show_cheque_payments': config.app_show_cheque_payments,
            'app_show_customer_outstanding': config.app_show_customer_outstanding,
            'app_show_customer_not_visit': config.app_show_customer_not_visit,
            'app_show_update_customer': config.app_show_update_customer,
            # Customer & Geolocation
            'app_allow_create_customer': config.app_allow_create_customer,
            'app_enable_customer_creation_geolocation': config.app_enable_customer_creation_geolocation,
            'app_require_customer_creation_geolocation': config.app_require_customer_creation_geolocation,
            'app_check_customer_selection_geolocation': config.app_check_customer_selection_geolocation,
            'app_validate_customer_distance': config.app_validate_customer_distance,
            'app_max_customer_distance_meters': config.app_max_customer_distance_meters,
        }
