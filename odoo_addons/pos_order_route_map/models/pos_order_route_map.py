from odoo import models, fields, api
from datetime import datetime, time
import pytz
import re
import json
import html

class PosOrderRouteMap(models.TransientModel):
    _name = 'pos.order.route.map'
    _description = 'POS Order Route Map & Customer Visits'

    pos_config_id = fields.Many2one('pos.config', string='POS Configuration', required=True)
    date = fields.Date(string='Date', default=fields.Date.context_today, required=True)
    route_name = fields.Char(string='Assigned Route', compute='_compute_route_name')
    map_html = fields.Html(string='Route Map', sanitize=False, compute='_compute_map_html')

    @api.model
    def default_get(self, fields_list):
        res = super().default_get(fields_list)
        if 'pos_config_id' in fields_list and not res.get('pos_config_id'):
            # Default to current user's config or first pos.config
            config = False
            PosConfig = self.env['pos.config']
            if 'basic_employee_ids' in PosConfig._fields:
                config = PosConfig.search([
                    ('basic_employee_ids.user_id', '=', self.env.uid)
                ], limit=1)
            elif 'employee_ids' in PosConfig._fields:
                config = PosConfig.search([
                    ('employee_ids.user_id', '=', self.env.uid)
                ], limit=1)
            if not config:
                config = PosConfig.search([], limit=1)
            if config:
                res['pos_config_id'] = config.id
        return res

    def _extract_coordinates(self, location_str):
        if not location_str:
            return None
        q_match = re.search(r'q=([-+]?\d*\.\d+|\d+),([-+]?\d*\.\d+|\d+)', location_str)
        if q_match:
            try:
                return float(q_match.group(1)), float(q_match.group(2))
            except ValueError:
                pass

        coords_match = re.search(r'([-+]?\d*\.\d+|\d+),([-+]?\d*\.\d+|\d+)', location_str)
        if coords_match:
            try:
                return float(coords_match.group(1)), float(coords_match.group(2))
            except ValueError:
                pass
        return None

    @api.depends('pos_config_id', 'date')
    def _compute_route_name(self):
        for rec in self:
            if not rec.pos_config_id:
                rec.route_name = 'No Configuration'
                continue

            assigned_route = rec._get_assigned_route()
            rec.route_name = assigned_route.name if assigned_route else 'No Assigned Route'

    def _get_assigned_route(self):
        self.ensure_one()
        assigned_route = None
        if 'pos.session.route' in self.env:
            domain = [('session_id', '=', self.pos_config_id.id)]
            if 'date' in self.env['pos.session.route']._fields:
                domain.append(('date', '=', self.date))
            route_assign = self.env['pos.session.route'].search(domain, order='id desc', limit=1)
            if route_assign and route_assign.route_id:
                assigned_route = route_assign.route_id

        if not assigned_route and hasattr(self.pos_config_id, 'session_route_id') and self.pos_config_id.session_route_id:
            assigned_route = self.pos_config_id.session_route_id

        if not assigned_route and 'pos.session.route' in self.env:
            route_assign = self.env['pos.session.route'].search([
                ('session_id', '=', self.pos_config_id.id)
            ], order='id desc', limit=1)
            if route_assign and route_assign.route_id:
                assigned_route = route_assign.route_id

        return assigned_route

    @api.depends('pos_config_id', 'date')
    def _compute_map_html(self):
        for rec in self:
            if not rec.pos_config_id or not rec.date:
                rec.map_html = '<div style="padding: 40px; color: #94a3b8; text-align: center; background-color: #0f172a; border-radius: 12px; margin: 20px; font-family: \'Plus Jakarta Sans\', sans-serif;"><i class="fa fa-info-circle" style="font-size: 24px; color: #3b82f6; margin-bottom: 10px; display: block;"></i>Please select POS Configuration and Date to view the route map.</div>'
                continue

            tz_name = self.env.context.get('tz') or self.env.user.tz or 'Asia/Colombo'
            try:
                tz = pytz.timezone(tz_name)
            except Exception:
                tz = pytz.utc

            local_start = tz.localize(datetime.combine(rec.date, time.min))
            local_end = tz.localize(datetime.combine(rec.date, time.max))

            utc_start = local_start.astimezone(pytz.utc).replace(tzinfo=None)
            utc_end = local_end.astimezone(pytz.utc).replace(tzinfo=None)

            currency = rec.pos_config_id.currency_id or self.env.company.currency_id
            curr_symbol = currency.symbol or 'Rs'

            # 1. Assigned Route & Route Customers
            assigned_route = rec._get_assigned_route()
            route_partners = self.env['res.partner'].search([
                ('route_id', '=', assigned_route.id)
            ]) if assigned_route else self.env['res.partner'].browse([])

            route_partner_dict = {p.id: p for p in route_partners}

            # 2. Orders on this date for this config
            orders = self.env['pos.order'].search([
                ('config_id', '=', rec.pos_config_id.id),
                ('date_order', '>=', utc_start),
                ('date_order', '<=', utc_end),
                ('state', '!=', 'cancel')
            ], order='date_order asc')

            # 3. Unproductive Records (Customer Not Visit Reasons)
            unproductive_map = {}
            if 'customer.not.visit.reasons' in self.env:
                unproductive_recs = self.env['customer.not.visit.reasons'].search([
                    ('create_date', '>=', utc_start),
                    ('create_date', '<=', utc_end),
                ])
                for u in unproductive_recs:
                    if u.customer_id:
                        u_time = pytz.utc.localize(u.create_date).astimezone(tz).strftime('%I:%M %p')
                        unproductive_map[u.customer_id.id] = {
                            'reason': u.reason_id.name if u.reason_id else 'No Reason Specified',
                            'details': u.addtional_details or '',
                            'time': u_time,
                        }

            # 5. Process Productive Orders & Collections Breakdown
            total_cash = 0.0
            total_cheque = 0.0
            total_credit = 0.0
            total_collection = 0.0
            total_sales_value = 0.0
            total_return_value = 0.0
            total_items_sold = 0
            total_return_items = 0

            productive_items = []
            productive_partner_ids = set()

            seq = 1
            for order in orders:
                partner = order.partner_id
                if not partner:
                    continue

                productive_partner_ids.add(partner.id)

                lat_lng = rec._extract_coordinates(partner.google_location)

                order_utc = pytz.utc.localize(order.date_order)
                order_local = order_utc.astimezone(tz)
                time_str = order_local.strftime('%I:%M %p')

                # Calculate lines
                sale_items = sum(line.qty for line in order.lines if line.qty > 0)
                sale_val = sum(line.price_subtotal_incl for line in order.lines if line.qty > 0)
                ret_items = sum(abs(line.qty) for line in order.lines if line.qty < 0)
                ret_val = sum(abs(line.price_subtotal_incl) for line in order.lines if line.qty < 0)

                total_sales_value += sale_val
                total_return_value += ret_val
                total_items_sold += sale_items
                total_return_items += ret_items

                # Payment methods
                pm_names = []
                pm_breakdown = []
                for p in order.payment_ids:
                    pm_name = p.payment_method_id.name if p.payment_method_id else 'Cash'
                    pm_amt = p.amount
                    total_collection += pm_amt

                    pm_name_lower = (pm_name or '').lower()
                    if 'cash' in pm_name_lower or getattr(p.payment_method_id, 'is_cash_count', False):
                        total_cash += pm_amt
                        category = 'Cash'
                    elif 'cheque' in pm_name_lower or 'check' in pm_name_lower:
                        total_cheque += pm_amt
                        category = 'Cheque'
                    else:
                        total_credit += pm_amt
                        category = 'Credit'

                    pm_names.append(category)
                    chq_info = f" (Chq #{p.cheque_number})" if hasattr(p, 'cheque_number') and p.cheque_number else ''
                    pm_breakdown.append(f"{category}: {curr_symbol} {pm_amt:,.2f}{chq_info}")

                unique_pm = list(dict.fromkeys(pm_names))
                pm_display = ', '.join(unique_pm) if unique_pm else 'Cash'

                productive_items.append({
                    'status': 'productive',
                    'sequence': seq,
                    'partner_id': partner.id,
                    'partner_name': partner.name,
                    'partner_code': partner.customer_code or '',
                    'mobile': partner.mobile or partner.phone or '',
                    'address': partner.street_custom or partner.street or partner.city_custom or '',
                    'pos_reference': order.pos_reference or order.name,
                    'order_id': order.id,
                    'time': time_str,
                    'items_count': int(sale_items),
                    'order_value': float(sale_val),
                    'return_items_count': int(ret_items),
                    'return_value': float(ret_val),
                    'net_total': float(order.amount_total),
                    'payment_method': pm_display,
                    'payment_breakdown': pm_breakdown,
                    'lat': lat_lng[0] if lat_lng else None,
                    'lng': lat_lng[1] if lat_lng else None,
                })
                seq += 1

            # 6. Unproductive Customers
            unproductive_items = []
            unproductive_partner_ids = set()

            for partner_id, u_info in unproductive_map.items():
                if partner_id in productive_partner_ids:
                    continue  # already productive on this day

                partner = self.env['res.partner'].browse(partner_id)
                if not partner.exists():
                    continue

                lat_lng = rec._extract_coordinates(partner.google_location)
                unproductive_partner_ids.add(partner_id)

                unproductive_items.append({
                    'status': 'unproductive',
                    'sequence': None,
                    'partner_id': partner.id,
                    'partner_name': partner.name,
                    'partner_code': partner.customer_code or '',
                    'mobile': partner.mobile or partner.phone or '',
                    'address': partner.street_custom or partner.street or partner.city_custom or '',
                    'time': u_info['time'],
                    'reason': u_info['reason'],
                    'details': u_info['details'],
                    'lat': lat_lng[0] if lat_lng else None,
                    'lng': lat_lng[1] if lat_lng else None,
                })

            # 7. Missed Customers (Route customers who had neither order nor unproductive visit)
            missed_items = []
            for partner_id, partner in route_partner_dict.items():
                if partner_id in productive_partner_ids or partner_id in unproductive_partner_ids:
                    continue

                lat_lng = rec._extract_coordinates(partner.google_location)
                missed_items.append({
                    'status': 'missed',
                    'sequence': None,
                    'partner_id': partner.id,
                    'partner_name': partner.name,
                    'partner_code': partner.customer_code or '',
                    'mobile': partner.mobile or partner.phone or '',
                    'address': partner.street_custom or partner.street or partner.city_custom or '',
                    'route_name': assigned_route.name if assigned_route else 'Assigned Route',
                    'lat': lat_lng[0] if lat_lng else None,
                    'lng': lat_lng[1] if lat_lng else None,
                })

            all_customers = productive_items + unproductive_items + missed_items

            api_key = self.env['ir.config_parameter'].sudo().get_param('pos_order_route_map.google_maps_api_key', '')
            if not api_key:
                rec.map_html = '<div style="padding: 40px; color: #f87171; text-align: center; background-color: #0f172a; border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 12px; margin: 20px; font-family: \'Plus Jakarta Sans\', sans-serif;"><i class="fa fa-exclamation-triangle" style="font-size: 24px; color: #ef4444; margin-bottom: 10px; display: block;"></i>Google Maps API Key is not configured. Please configure it in Point of Sale settings.</div>'
                continue

            summary_data = {
                'config_name': rec.pos_config_id.name,
                'date_str': rec.date.strftime('%Y-%m-%d'),
                'route_name': assigned_route.name if assigned_route else 'No Assigned Route',
                'currency_symbol': curr_symbol,
                'total_route_customers': len(route_partners),
                'productive_count': len(productive_items),
                'unproductive_count': len(unproductive_items),
                'missed_count': len(missed_items),
                'total_orders': len(orders),
                'gps_count': len([c for c in all_customers if c['lat'] is not None and c['lng'] is not None]),
                'total_cash': total_cash,
                'total_cheque': total_cheque,
                'total_credit': total_credit,
                'total_collection': total_collection,
                'total_sales_value': total_sales_value,
                'total_return_value': total_return_value,
                'net_sales_value': total_sales_value - total_return_value,
                'total_items_sold': int(total_items_sold),
                'total_return_items': int(total_return_items),
            }

            all_customers_json = json.dumps(all_customers)
            summary_json = json.dumps(summary_data)

            html_template = rec._get_dashboard_html_template()
            full_html = html_template \
                .replace('__CONFIG_NAME__', html.escape(rec.pos_config_id.name)) \
                .replace('__DATE_STR__', rec.date.strftime('%Y-%m-%d')) \
                .replace('__ROUTE_NAME__', html.escape(assigned_route.name if assigned_route else 'No Assigned Route')) \
                .replace('__SUMMARY_JSON__', summary_json) \
                .replace('__CUSTOMERS_JSON__', all_customers_json) \
                .replace('__API_KEY__', api_key)

            escaped_html = html.escape(full_html)
            rec.map_html = f'<iframe srcdoc="{escaped_html}" style="width: 100%; height: 100%; border: none; margin: 0; padding: 0; display: block;"></iframe>'

    def _get_dashboard_html_template(self):
        return """<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>POS Route Dashboard</title>
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
    <style>
        :root {
            --bg-primary: #ffffff;
            --bg-secondary: #f8fafc;
            --bg-card: #ffffff;
            --bg-card-hover: #f1f5f9;
            --border-color: #e2e8f0;
            --border-subtle: #f1f5f9;
            --text-primary: #0f172a;
            --text-secondary: #64748b;
            --text-muted: #94a3b8;
            --input-bg: #ffffff;
            --input-border: #cbd5e1;
            --tab-bg: #f1f5f9;
            --tab-active-bg: #ffffff;
            --accent-blue: #2563eb;
            --accent-green: #10b981;
            --accent-red: #ef4444;
            --accent-purple: #8b5cf6;
            --accent-amber: #f59e0b;
            --card-shadow: 0 1px 3px rgba(0,0,0,0.04);
            --header-grad: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
            --floating-bg: rgba(255, 255, 255, 0.96);
            --floating-border: #cbd5e1;
        }

        [data-theme="dark"] {
            --bg-primary: #0b1120;
            --bg-secondary: #0f172a;
            --bg-card: #141e33;
            --bg-card-hover: #1e293b;
            --border-color: rgba(255, 255, 255, 0.08);
            --border-subtle: rgba(255, 255, 255, 0.04);
            --text-primary: #f8fafc;
            --text-secondary: #94a3b8;
            --text-muted: #64748b;
            --input-bg: #141e33;
            --input-border: rgba(255, 255, 255, 0.12);
            --tab-bg: #070d19;
            --tab-active-bg: #1e293b;
            --accent-blue: #3b82f6;
            --accent-green: #10b981;
            --accent-red: #f43f5e;
            --accent-purple: #a855f7;
            --accent-amber: #fbbf24;
            --card-shadow: 0 4px 14px rgba(0,0,0,0.3);
            --header-grad: linear-gradient(180deg, #111a2e 0%, #0b1120 100%);
            --floating-bg: rgba(15, 23, 42, 0.94);
            --floating-border: rgba(255, 255, 255, 0.12);
        }

        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        body, html {
            width: 100%;
            height: 100%;
            overflow: hidden;
            font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background-color: var(--bg-primary);
            color: var(--text-primary);
            transition: background-color 0.2s ease, color 0.2s ease;
        }

        #container {
            display: flex;
            width: 100vw;
            height: 100vh;
            position: relative;
            overflow: hidden;
        }

        /* Sidebar */
        #sidebar {
            width: 410px;
            background-color: var(--bg-secondary);
            border-right: 1px solid var(--border-color);
            display: flex;
            flex-direction: column;
            box-shadow: 4px 0 25px rgba(0, 0, 0, 0.15);
            z-index: 10;
            height: 100%;
            overflow: hidden;
            transition: transform 0.25s ease, width 0.25s ease;
            flex-shrink: 0;
            position: relative;
        }

        #sidebar.collapsed {
            transform: translateX(-100%);
            width: 0;
            border-right: none;
        }

        #sidebar-header {
            padding: 14px 16px 10px 16px;
            background: var(--header-grad);
            border-bottom: 1px solid var(--border-color);
            flex-shrink: 0;
        }

        .header-top-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 6px;
        }

        .rep-title-badge {
            font-size: 1.1rem;
            font-weight: 700;
            color: var(--text-primary);
            display: flex;
            align-items: center;
            gap: 8px;
        }

        .rep-title-badge i {
            color: var(--accent-blue);
            font-size: 1rem;
        }

        .route-pill {
            font-size: 0.72rem;
            font-weight: 600;
            background: rgba(16, 185, 129, 0.12);
            color: var(--accent-green);
            border: 1px solid rgba(16, 185, 129, 0.25);
            padding: 2px 8px;
            border-radius: 12px;
            display: inline-flex;
            align-items: center;
            gap: 4px;
            max-width: 170px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .btn-sidebar-collapse {
            background: transparent;
            border: 1px solid var(--border-color);
            color: var(--text-secondary);
            width: 26px;
            height: 26px;
            border-radius: 6px;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: all 0.15s ease;
            margin-left: 6px;
        }

        .btn-sidebar-collapse:hover {
            color: var(--accent-blue);
            border-color: var(--accent-blue);
        }

        .meta-strip {
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 0.75rem;
            color: var(--text-secondary);
            margin-bottom: 10px;
        }

        /* Financial Collections Panel */
        .collections-card {
            background: var(--bg-card);
            border: 1px solid var(--border-color);
            border-radius: 10px;
            padding: 10px 12px;
            margin-bottom: 10px;
            box-shadow: var(--card-shadow);
        }

        .collections-header {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            margin-bottom: 8px;
        }

        .collections-title {
            font-size: 0.7rem;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.6px;
            color: var(--text-secondary);
        }

        .collections-total-amt {
            font-size: 1.05rem;
            font-weight: 800;
            color: var(--text-primary);
        }

        .collections-grid-row {
            display: grid;
            grid-template-columns: 1fr 1fr 1fr;
            gap: 6px;
            text-align: center;
        }

        .payment-box {
            background-color: var(--bg-secondary);
            border: 1px solid var(--border-color);
            border-radius: 6px;
            padding: 6px 4px;
        }

        .payment-box.col-cash { border-bottom: 2.5px solid var(--accent-green); }
        .payment-box.col-cheque { border-bottom: 2.5px solid var(--accent-purple); }
        .payment-box.col-credit { border-bottom: 2.5px solid var(--accent-amber); }

        .payment-box-lbl {
            font-size: 0.65rem;
            color: var(--text-secondary);
            font-weight: 700;
            text-transform: uppercase;
        }

        .payment-box-val {
            font-size: 0.78rem;
            font-weight: 700;
            color: var(--text-primary);
            margin-top: 2px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .sales-returns-strip {
            margin-top: 7px;
            padding-top: 6px;
            border-top: 1px dashed var(--border-color);
            display: flex;
            justify-content: space-between;
            font-size: 0.68rem;
            color: var(--text-secondary);
        }

        .sales-returns-strip strong {
            color: var(--text-primary);
        }

        /* Filter Tabs */
        .filter-tabs-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 4px;
            margin-bottom: 10px;
            background: var(--tab-bg);
            padding: 3px;
            border-radius: 8px;
            border: 1px solid var(--border-subtle);
        }

        .filter-tab {
            background: transparent;
            border: none;
            padding: 5px 3px;
            border-radius: 6px;
            font-size: 0.7rem;
            font-weight: 600;
            color: var(--text-secondary);
            cursor: pointer;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 2px;
            transition: all 0.15s ease;
        }

        .filter-tab:hover {
            color: var(--text-primary);
        }

        .filter-tab.active {
            background: var(--tab-active-bg);
            color: var(--text-primary);
            box-shadow: 0 1px 4px rgba(0,0,0,0.12);
        }

        .filter-tab.tab-prod.active { color: var(--accent-green); }
        .filter-tab.tab-unprod.active { color: var(--accent-red); }
        .filter-tab.tab-miss.active { color: var(--accent-blue); }

        .filter-tab-count {
            font-size: 0.76rem;
            font-weight: 800;
        }

        /* Search & Actions */
        .search-container {
            display: flex;
            gap: 8px;
            margin-bottom: 8px;
        }

        .search-box-wrap {
            position: relative;
            flex: 1;
        }

        .search-box-wrap input {
            width: 100%;
            padding: 7px 10px 7px 30px;
            border-radius: 6px;
            border: 1px solid var(--input-border);
            font-size: 0.75rem;
            outline: none;
            background: var(--input-bg);
            color: var(--text-primary);
            transition: border-color 0.15s ease;
        }

        .search-box-wrap input:focus {
            border-color: var(--accent-blue);
        }

        .search-box-wrap i {
            position: absolute;
            left: 10px;
            top: 50%;
            transform: translateY(-50%);
            color: var(--text-muted);
            font-size: 0.72rem;
        }

        .directions-btn {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            width: 100%;
            background-color: var(--bg-card);
            border: 1px solid var(--border-color);
            border-radius: 6px;
            padding: 6px 10px;
            font-size: 0.74rem;
            font-weight: 600;
            color: var(--text-primary);
            cursor: pointer;
            transition: all 0.15s ease;
        }

        .directions-btn:hover:not([disabled]) {
            background-color: var(--bg-card-hover);
            border-color: var(--accent-blue);
            color: var(--accent-blue);
        }

        /* Sidebar Customer List */
        #customer-list {
            flex: 1 1 auto;
            overflow-y: auto;
            padding: 10px 14px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            background-color: var(--bg-secondary);
        }

        #customer-list::-webkit-scrollbar {
            width: 5px;
        }
        #customer-list::-webkit-scrollbar-thumb {
            background: var(--border-color);
            border-radius: 3px;
        }

        .customer-card {
            background-color: var(--bg-card);
            border: 1px solid var(--border-color);
            border-radius: 8px;
            padding: 10px 10px 10px 20px;
            position: relative;
            cursor: pointer;
            transition: all 0.15s ease;
            box-shadow: var(--card-shadow);
        }

        .customer-card:hover {
            border-color: var(--text-muted);
            transform: translateY(-1px);
        }

        .customer-card.active {
            border-color: var(--accent-blue);
            background-color: var(--bg-card-hover);
            box-shadow: 0 0 0 1px var(--accent-blue), 0 4px 14px rgba(59, 130, 246, 0.15);
        }

        .customer-card.card-productive { border-left: 3.5px solid var(--accent-green); }
        .customer-card.card-unproductive { border-left: 3.5px solid var(--accent-red); }
        .customer-card.card-missed { border-left: 3.5px solid var(--accent-blue); }

        .card-seq-pin {
            position: absolute;
            top: 12px;
            left: -10px;
            width: 20px;
            height: 20px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-weight: 800;
            font-size: 0.65rem;
            color: #ffffff;
            border: 2px solid var(--bg-card);
            box-shadow: 0 2px 4px rgba(0,0,0,0.2);
            z-index: 2;
        }
        .card-seq-pin.pin-prod { background-color: var(--accent-green); }
        .card-seq-pin.pin-unprod { background-color: var(--accent-red); }
        .card-seq-pin.pin-miss { background-color: var(--accent-blue); }

        .card-top {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 2px;
        }
        .card-ref-id {
            font-size: 0.68rem;
            font-weight: 700;
            color: var(--text-secondary);
        }
        .card-time-badge {
            font-size: 0.7rem;
            color: var(--text-secondary);
            display: flex;
            align-items: center;
            gap: 3px;
        }
        .card-title {
            font-size: 0.85rem;
            font-weight: 700;
            color: var(--text-primary);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            margin-bottom: 2px;
        }
        .card-subtext {
            font-size: 0.7rem;
            color: var(--text-secondary);
            margin-bottom: 4px;
        }

        .metric-pill-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            background: var(--bg-secondary);
            border: 1px solid var(--border-color);
            border-radius: 5px;
            padding: 4px 6px;
            font-size: 0.7rem;
            margin-bottom: 4px;
        }

        .return-alert-tag {
            background-color: rgba(244, 63, 94, 0.12);
            color: var(--accent-red);
            border-radius: 4px;
            padding: 2px 5px;
            font-size: 0.65rem;
            font-weight: 600;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }

        .reason-alert-tag {
            background-color: rgba(239, 68, 68, 0.12);
            color: var(--accent-red);
            border-radius: 4px;
            padding: 3px 6px;
            font-size: 0.7rem;
            font-weight: 700;
            display: inline-flex;
            align-items: center;
            gap: 5px;
        }

        .pending-alert-tag {
            background-color: rgba(59, 130, 246, 0.12);
            color: var(--accent-blue);
            border-radius: 4px;
            padding: 2px 5px;
            font-size: 0.68rem;
            font-weight: 600;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }

        /* Map Container */
        #map-container {
            flex: 1 1 auto;
            height: 100%;
            position: relative;
            overflow: hidden;
        }

        #map {
            width: 100%;
            height: 100%;
        }

        /* Floating Controls & Theme Switcher on Map */
        .map-quick-toolbar {
            position: absolute;
            top: 14px;
            left: 14px;
            display: flex;
            align-items: center;
            gap: 8px;
            z-index: 5;
        }

        .toolbar-btn {
            background: var(--floating-bg);
            border: 1px solid var(--floating-border);
            color: var(--text-primary);
            padding: 6px 12px;
            border-radius: 20px;
            font-size: 0.74rem;
            font-weight: 600;
            cursor: pointer;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
            display: flex;
            align-items: center;
            gap: 6px;
            backdrop-filter: blur(8px);
            transition: all 0.15s ease;
        }

        .toolbar-btn:hover {
            border-color: var(--accent-blue);
            color: var(--accent-blue);
        }

        .toolbar-btn.active {
            background-color: var(--accent-blue);
            color: #ffffff;
            border-color: var(--accent-blue);
        }

        #btn-sidebar-expand {
            background: var(--floating-bg);
            border: 1px solid var(--floating-border);
            color: var(--text-primary);
            padding: 6px 10px;
            border-radius: 20px;
            font-size: 0.74rem;
            font-weight: 600;
            cursor: pointer;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
            display: flex;
            align-items: center;
            gap: 4px;
            backdrop-filter: blur(8px);
        }

        #btn-sidebar-expand:hover {
            color: var(--accent-blue);
        }

        /* Map Legend */
        .floating-legend {
            position: absolute;
            bottom: 22px;
            left: 16px;
            background: var(--floating-bg);
            backdrop-filter: blur(8px);
            border: 1px solid var(--floating-border);
            border-radius: 8px;
            padding: 8px 12px;
            box-shadow: 0 4px 16px rgba(0,0,0,0.15);
            font-size: 0.7rem;
            z-index: 5;
            display: flex;
            flex-direction: column;
            gap: 5px;
            color: var(--text-primary);
        }

        .legend-row {
            display: flex;
            align-items: center;
            gap: 8px;
            font-weight: 500;
        }

        .legend-circle {
            width: 11px;
            height: 11px;
            border-radius: 50%;
            border: 1.5px solid #ffffff;
            box-shadow: 0 1px 3px rgba(0,0,0,0.25);
        }
        .legend-circle.leg-prod { background-color: var(--accent-green); }
        .legend-circle.leg-unprod { background-color: var(--accent-red); }
        .legend-circle.leg-miss { background-color: var(--accent-blue); }

        /* Speech Bubble Labels */
        .map-speech-bubble {
            color: #ffffff !important;
            font-family: 'Plus Jakarta Sans', 'Inter', sans-serif !important;
            font-size: 11px !important;
            font-weight: 700 !important;
            padding: 3px 8px !important;
            border-radius: 4px !important;
            border: 1px solid #ffffff !important;
            white-space: nowrap !important;
            transform: translate(-50%, -36px) !important;
            display: block !important;
            box-shadow: 0 2px 8px rgba(0,0,0,0.3) !important;
            pointer-events: none !important;
        }
        .map-speech-bubble.bubble-prod { background-color: #059669 !important; }
        .map-speech-bubble.bubble-unprod { background-color: #dc2626 !important; }
        .map-speech-bubble.bubble-miss { background-color: #2563eb !important; }

        /* Empty State */
        .empty-indicator {
            text-align: center;
            padding: 40px 20px;
            color: var(--text-secondary);
        }
        .empty-indicator i {
            font-size: 2rem;
            color: var(--text-muted);
            margin-bottom: 10px;
            display: block;
        }
    </style>
</head>
<body data-theme="dark">
    <div id="container">
        <!-- Sidebar -->
        <div id="sidebar">
            <div id="sidebar-header">
                <div class="header-top-row">
                    <div class="rep-title-badge">
                        <i class="fa-solid fa-user-tie"></i>
                        <span>__CONFIG_NAME__</span>
                    </div>
                    <div style="display: flex; align-items: center;">
                        <span class="route-pill" title="__ROUTE_NAME__">
                            <i class="fa-solid fa-route"></i> __ROUTE_NAME__
                        </span>
                        <button class="btn-sidebar-collapse" onclick="toggleSidebar()" title="Collapse Sidebar">
                            <i class="fa-solid fa-chevron-left"></i>
                        </button>
                    </div>
                </div>
                <div class="meta-strip">
                    <span><i class="fa-regular fa-calendar me-1"></i> __DATE_STR__</span>
                    <span id="route-distance-badge" style="display: none;">
                        <i class="fa-solid fa-road me-1" style="color: var(--accent-blue);"></i> <strong id="route-distance-num">0.0</strong> km
                    </span>
                </div>

                <!-- Collections Panel -->
                <div class="collections-card">
                    <div class="collections-header">
                        <span class="collections-title">Total Collection</span>
                        <span class="collections-total-amt" id="val-total-collection">0.00</span>
                    </div>
                    <div class="collections-grid-row">
                        <div class="payment-box col-cash">
                            <div class="payment-box-lbl">Cash</div>
                            <div class="payment-box-val" id="val-cash-amt">0.00</div>
                        </div>
                        <div class="payment-box col-cheque">
                            <div class="payment-box-lbl">Cheque</div>
                            <div class="payment-box-val" id="val-cheque-amt">0.00</div>
                        </div>
                        <div class="payment-box col-credit">
                            <div class="payment-box-lbl">Credit</div>
                            <div class="payment-box-val" id="val-credit-amt">0.00</div>
                        </div>
                    </div>
                    <div class="sales-returns-strip">
                        <span>Gross: <strong id="val-gross-sales">0.00</strong></span>
                        <span>Returns: <strong id="val-returns-sales" style="color: var(--accent-red);">0.00</strong></span>
                        <span>Net: <strong id="val-net-sales">0.00</strong></span>
                    </div>
                </div>

                <!-- Status Filter Tabs -->
                <div class="filter-tabs-grid">
                    <button class="filter-tab active" onclick="applyStatusFilter('all')">
                        <span>All</span>
                        <span class="filter-tab-count" id="count-tab-all">0</span>
                    </button>
                    <button class="filter-tab tab-prod" onclick="applyStatusFilter('productive')">
                        <span>Productive</span>
                        <span class="filter-tab-count" id="count-tab-prod" style="color: var(--accent-green);">0</span>
                    </button>
                    <button class="filter-tab tab-unprod" onclick="applyStatusFilter('unproductive')">
                        <span>Unproductive</span>
                        <span class="filter-tab-count" id="count-tab-unprod" style="color: var(--accent-red);">0</span>
                    </button>
                    <button class="filter-tab tab-miss" onclick="applyStatusFilter('missed')">
                        <span>Missed</span>
                        <span class="filter-tab-count" id="count-tab-miss" style="color: var(--accent-blue);">0</span>
                    </button>
                </div>

                <!-- Search & Directions -->
                <div class="search-container">
                    <div class="search-box-wrap">
                        <i class="fa-solid fa-magnifying-glass"></i>
                        <input type="text" id="sidebar-search-box" placeholder="Search customer, code, order..." onkeyup="filterSidebarCustomerList()">
                    </div>
                </div>
                <button class="directions-btn" id="btn-google-directions" onclick="openGoogleDirections()" disabled>
                    <i class="fa-solid fa-location-arrow" style="color: var(--accent-blue);"></i>
                    <span>Open Directions in Google Maps</span>
                </button>
            </div>

            <!-- Customer List -->
            <div id="customer-list"></div>
        </div>

        <!-- Map Container -->
        <div id="map-container">
            <!-- Quick Toolbar on Map -->
            <div class="map-quick-toolbar">
                <button id="btn-sidebar-expand" onclick="toggleSidebar()" style="display: none;" title="Expand Sidebar">
                    <i class="fa-solid fa-bars"></i>
                    <span>Sidebar</span>
                </button>
                <button class="toolbar-btn" id="btn-theme-toggle" onclick="toggleTheme()" title="Toggle Dark/Light Mode">
                    <i class="fa-solid fa-moon" id="theme-toggle-icon"></i>
                    <span id="theme-toggle-text">Dark</span>
                </button>
                <button class="toolbar-btn active" id="btn-labels-mode" onclick="cycleLabelMode()" title="Toggle Map Labels">
                    <i class="fa-solid fa-tag"></i>
                    <span id="label-mode-text">Billed Labels</span>
                </button>
            </div>

            <div id="map"></div>

            <!-- Map Legend -->
            <div class="floating-legend">
                <div class="legend-row"><span class="legend-circle leg-prod"></span> Productive Order</div>
                <div class="legend-row"><span class="legend-circle leg-unprod"></span> Unproductive Visit</div>
                <div class="legend-row"><span class="legend-circle leg-miss"></span> Missed Customer</div>
            </div>
        </div>
    </div>

    <script>
        const summary = __SUMMARY_JSON__;
        const customers = __CUSTOMERS_JSON__;
        let map = null;
        let markers = [];
        let polylines = [];
        let currentFilter = 'all';
        let labelMode = 'billed_only'; // 'billed_only' | 'all' | 'none'
        let currentTheme = 'dark';

        const darkMapStyles = [
            { elementType: "geometry", stylers: [{ color: "#242f3e" }] },
            { elementType: "labels.text.stroke", stylers: [{ color: "#242f3e" }] },
            { elementType: "labels.text.fill", stylers: [{ color: "#746855" }] },
            { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#d59563" }] },
            { featureType: "poi", elementType: "labels.text.fill", stylers: [{ color: "#d59563" }] },
            { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#263c3f" }] },
            { featureType: "poi.park", elementType: "labels.text.fill", stylers: [{ color: "#6b9a76" }] },
            { featureType: "road", elementType: "geometry", stylers: [{ color: "#38414e" }] },
            { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#212a37" }] },
            { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: "#9ca5b3" }] },
            { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#746855" }] },
            { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#1f2835" }] },
            { featureType: "road.highway", elementType: "labels.text.fill", stylers: [{ color: "#f3d19c" }] },
            { featureType: "transit", elementType: "geometry", stylers: [{ color: "#2f3948" }] },
            { featureType: "transit.station", elementType: "labels.text.fill", stylers: [{ color: "#d59563" }] },
            { featureType: "water", elementType: "geometry", stylers: [{ color: "#17263c" }] },
            { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#515c6d" }] },
            { featureType: "water", elementType: "labels.text.stroke", stylers: [{ color: "#17263c" }] }
        ];

        function formatCurrency(val) {
            return (summary.currency_symbol || 'Rs') + ' ' + (val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }

        function initDashboardTheme() {
            let theme = 'dark';
            try {
                const saved = localStorage.getItem('pos_route_map_theme');
                if (saved === 'light' || saved === 'dark') {
                    theme = saved;
                } else if (window.parent && window.parent.document) {
                    const pDoc = window.parent.document.documentElement;
                    if (pDoc.getAttribute('data-color-scheme') === 'light' || pDoc.classList.contains('o_light_mode')) {
                        theme = 'light';
                    }
                }
            } catch(e) {}
            applyTheme(theme);
        }

        function applyTheme(theme) {
            currentTheme = theme;
            document.body.setAttribute('data-theme', theme);
            try { localStorage.setItem('pos_route_map_theme', theme); } catch(e) {}

            const icon = document.getElementById('theme-toggle-icon');
            const txt = document.getElementById('theme-toggle-text');
            if (icon && txt) {
                if (theme === 'dark') {
                    icon.className = 'fa-solid fa-moon';
                    txt.innerText = 'Dark';
                } else {
                    icon.className = 'fa-solid fa-sun';
                    txt.innerText = 'Light';
                }
            }

            if (map && map.getMapTypeId() === 'roadmap') {
                map.setOptions({ styles: theme === 'dark' ? darkMapStyles : null });
            }
        }

        function toggleTheme() {
            applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
        }

        function toggleSidebar() {
            const sidebar = document.getElementById('sidebar');
            const expandBtn = document.getElementById('btn-sidebar-expand');
            if (!sidebar || !expandBtn) return;

            sidebar.classList.toggle('collapsed');
            if (sidebar.classList.contains('collapsed')) {
                expandBtn.style.display = 'flex';
            } else {
                expandBtn.style.display = 'none';
            }
        }

        function cycleLabelMode() {
            const btnText = document.getElementById('label-mode-text');
            if (labelMode === 'billed_only') {
                labelMode = 'all';
                btnText.innerText = 'All Labels';
            } else if (labelMode === 'all') {
                labelMode = 'none';
                btnText.innerText = 'Pins Only';
            } else {
                labelMode = 'billed_only';
                btnText.innerText = 'Billed Labels';
            }
            refreshLabelVisibility();
        }

        function refreshLabelVisibility() {
            markers.forEach(item => {
                if (!item.labelMarker) return;
                const matchesFilter = (currentFilter === 'all' || currentFilter === item.status);
                if (!matchesFilter) {
                    item.labelMarker.setVisible(false);
                    return;
                }

                if (labelMode === 'all') {
                    item.labelMarker.setVisible(true);
                } else if (labelMode === 'billed_only') {
                    item.labelMarker.setVisible(item.status === 'productive');
                } else {
                    item.labelMarker.setVisible(false);
                }
            });
        }

        function renderSummaryStats() {
            document.getElementById('val-total-collection').innerText = formatCurrency(summary.total_collection);
            document.getElementById('val-cash-amt').innerText = formatCurrency(summary.total_cash);
            document.getElementById('val-cheque-amt').innerText = formatCurrency(summary.total_cheque);
            document.getElementById('val-credit-amt').innerText = formatCurrency(summary.total_credit);

            document.getElementById('val-gross-sales').innerText = formatCurrency(summary.total_sales_value);
            document.getElementById('val-returns-sales').innerText = formatCurrency(summary.total_return_value);
            document.getElementById('val-net-sales').innerText = formatCurrency(summary.net_sales_value);

            document.getElementById('count-tab-all').innerText = customers.length;
            document.getElementById('count-tab-prod').innerText = summary.productive_count;
            document.getElementById('count-tab-unprod').innerText = summary.unproductive_count;
            document.getElementById('count-tab-miss').innerText = summary.missed_count;
        }

        function renderSidebarCards() {
            const list = document.getElementById('customer-list');
            list.innerHTML = '';

            if (customers.length === 0) {
                list.innerHTML = `
                    <div class="empty-indicator">
                        <i class="fa-solid fa-map-location-dot"></i>
                        <h4>No Data Available</h4>
                        <p style="font-size: 0.8rem; margin-top: 4px;">No POS orders or visits recorded for this configuration on this date.</p>
                    </div>
                `;
                return;
            }

            customers.forEach((cust, index) => {
                const hasLocation = cust.lat !== null && cust.lng !== null;
                const card = document.createElement('div');
                card.className = `customer-card card-${cust.status}`;
                card.setAttribute('data-status', cust.status);
                card.id = `card-${index}`;

                let badgeHtml = '';
                let contentHtml = '';

                if (cust.status === 'productive') {
                    badgeHtml = `<div class="card-seq-pin pin-prod">${cust.sequence}</div>`;
                    contentHtml = `
                        <div class="card-top">
                            <span class="card-ref-id">${cust.pos_reference}</span>
                            <span class="card-time-badge"><i class="fa-regular fa-clock"></i> ${cust.time}</span>
                        </div>
                        <div class="card-title">${cust.partner_name}</div>
                        <div class="card-subtext">${cust.partner_code || 'No Code'} &bull; ${cust.mobile || ''}</div>
                        
                        <div class="metric-pill-row">
                            <span style="font-weight: 700; color: var(--text-primary);">${formatCurrency(cust.net_total)}</span>
                            <span style="color: var(--text-secondary);"><i class="fa-solid fa-box-open"></i> ${cust.items_count} items</span>
                            <span style="font-size: 0.65rem; font-weight: 600; color: var(--text-secondary);">${cust.payment_method}</span>
                        </div>
                        ${cust.return_items_count > 0 ? `
                            <div class="return-alert-tag">
                                <i class="fa-solid fa-arrow-rotate-left"></i>
                                <span>Returned: ${cust.return_items_count} items (-${formatCurrency(cust.return_value)})</span>
                            </div>
                        ` : ''}
                    `;
                } else if (cust.status === 'unproductive') {
                    badgeHtml = `<div class="card-seq-pin pin-unprod"><i class="fa-solid fa-xmark"></i></div>`;
                    contentHtml = `
                        <div class="card-top">
                            <span class="card-ref-id" style="color: var(--accent-red);">UNPRODUCTIVE VISIT</span>
                            <span class="card-time-badge"><i class="fa-regular fa-clock"></i> ${cust.time}</span>
                        </div>
                        <div class="card-title">${cust.partner_name}</div>
                        <div class="card-subtext">${cust.partner_code || 'No Code'} &bull; ${cust.mobile || ''}</div>
                        
                        <div class="reason-alert-tag">
                            <i class="fa-solid fa-circle-exclamation"></i>
                            <span>${cust.reason}</span>
                        </div>
                        ${cust.details ? `<div style="font-size: 0.7rem; color: var(--text-secondary); font-style: italic; margin-top: 3px;">"${cust.details}"</div>` : ''}
                    `;
                } else {
                    badgeHtml = `<div class="card-seq-pin pin-miss">M</div>`;
                    contentHtml = `
                        <div class="card-top">
                            <span class="card-ref-id" style="color: var(--accent-blue);">MISSED CUSTOMER</span>
                            <span class="pending-alert-tag"><i class="fa-solid fa-clock-rotate-left"></i> Pending</span>
                        </div>
                        <div class="card-title">${cust.partner_name}</div>
                        <div class="card-subtext">${cust.partner_code || 'No Code'} &bull; ${cust.mobile || ''}</div>
                        ${cust.address ? `<div style="font-size: 0.7rem; color: var(--text-muted);"><i class="fa-solid fa-location-dot"></i> ${cust.address}</div>` : ''}
                    `;
                }

                if (!hasLocation) {
                    contentHtml += `<div style="color: var(--accent-red); font-size: 0.65rem; font-weight: 600; margin-top: 3px;"><i class="fa-solid fa-triangle-exclamation"></i> No GPS Location</div>`;
                }

                card.innerHTML = badgeHtml + contentHtml;

                card.addEventListener('click', () => {
                    highlightSidebarCard(index);
                    if (map && hasLocation) {
                        const targetMarker = markers.find(m => m.index === index);
                        if (targetMarker) {
                            map.panTo({ lat: cust.lat, lng: cust.lng });
                            map.setZoom(16);
                            closeAllInfoWindows();
                            targetMarker.infowindow.open(map, targetMarker.marker);
                        }
                    }
                });

                list.appendChild(card);
            });
        }

        function calculateDistance(lat1, lon1, lat2, lon2) {
            const R = 6371;
            const dLat = (lat2 - lat1) * Math.PI / 180;
            const dLon = (lon2 - lon1) * Math.PI / 180;
            const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
                      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                      Math.sin(dLon/2) * Math.sin(dLon/2);
            return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
        }

        function applyStatusFilter(filterType) {
            currentFilter = filterType;
            document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
            if (filterType === 'all') document.querySelector('.filter-tab:nth-child(1)').classList.add('active');
            if (filterType === 'productive') document.querySelector('.tab-prod').classList.add('active');
            if (filterType === 'unproductive') document.querySelector('.tab-unprod').classList.add('active');
            if (filterType === 'missed') document.querySelector('.tab-miss').classList.add('active');

            filterSidebarCustomerList();
            updateMarkerDisplay();
        }

        function filterSidebarCustomerList() {
            const q = document.getElementById('sidebar-search-box').value.toLowerCase();
            document.querySelectorAll('.customer-card').forEach(card => {
                const status = card.getAttribute('data-status');
                const text = card.innerText.toLowerCase();

                const matchF = (currentFilter === 'all' || currentFilter === status);
                const matchQ = !q || text.includes(q);

                card.style.display = (matchF && matchQ) ? 'block' : 'none';
            });
        }

        function updateMarkerDisplay() {
            markers.forEach(item => {
                const match = (currentFilter === 'all' || currentFilter === item.status);
                item.marker.setVisible(match);
            });
            refreshLabelVisibility();
        }

        // Initialize Map and Markers on Google callback
        function initMap() {
            const defaultCenter = { lat: 7.8731, lng: 80.7718 };
            map = new google.maps.Map(document.getElementById('map'), {
                zoom: 11,
                center: defaultCenter,
                mapTypeId: 'hybrid',
                mapTypeControl: true,
                mapTypeControlOptions: {
                    style: google.maps.MapTypeControlStyle.HORIZONTAL_BAR,
                    position: google.maps.ControlPosition.TOP_RIGHT
                },
                fullscreenControl: false,
                streetViewControl: true,
                zoomControl: true,
                zoomControlOptions: {
                    position: google.maps.ControlPosition.RIGHT_BOTTOM
                }
            });

            const bounds = new google.maps.LatLngBounds();
            let hasCoordinates = false;
            const productiveCoords = [];

            // 1. Customer Markers
            customers.forEach((cust, index) => {
                const hasLocation = cust.lat !== null && cust.lng !== null;
                if (!hasLocation) return;

                hasCoordinates = true;
                const latLng = { lat: cust.lat, lng: cust.lng };
                bounds.extend(latLng);

                if (cust.status === 'productive') {
                    productiveCoords.push(latLng);
                }

                let markerColor = '#10b981';
                let markerLabel = cust.sequence ? cust.sequence.toString() : '';
                let bubbleClass = 'bubble-prod';
                let markerScale = 12;

                if (cust.status === 'unproductive') {
                    markerColor = '#ef4444';
                    markerLabel = '✕';
                    bubbleClass = 'bubble-unprod';
                    markerScale = 10;
                } else if (cust.status === 'missed') {
                    markerColor = '#3b82f6';
                    markerLabel = 'M';
                    bubbleClass = 'bubble-miss';
                    markerScale = 9;
                }

                const marker = new google.maps.Marker({
                    position: latLng,
                    map: map,
                    label: {
                        text: markerLabel,
                        color: '#ffffff',
                        fontWeight: 'bold',
                        fontSize: '11px'
                    },
                    icon: {
                        path: google.maps.SymbolPath.CIRCLE,
                        fillColor: markerColor,
                        fillOpacity: 1,
                        strokeColor: '#ffffff',
                        strokeWeight: 2,
                        scale: markerScale
                    },
                    title: cust.partner_name
                });

                const labelMarker = new google.maps.Marker({
                    position: latLng,
                    map: map,
                    label: {
                        text: cust.partner_name,
                        className: `map-speech-bubble ${bubbleClass}`
                    },
                    icon: {
                        path: google.maps.SymbolPath.CIRCLE,
                        fillOpacity: 0,
                        strokeOpacity: 0,
                        scale: 1
                    },
                    title: cust.partner_name,
                    visible: (cust.status === 'productive')
                });

                let popupContent = '';
                if (cust.status === 'productive') {
                    popupContent = `
                        <div style="font-family: 'Plus Jakarta Sans', sans-serif; padding: 10px 14px; min-width: 250px; line-height: 1.5; color: #0f172a;">
                            <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #10b981; padding-bottom: 6px; margin-bottom: 8px;">
                                <h4 style="margin: 0; font-size: 0.95rem; font-weight: 700; color: #0f172a;">${cust.partner_name}</h4>
                                <span style="background-color: #ecfdf5; color: #065f46; font-size: 0.68rem; font-weight: 700; padding: 2px 6px; border-radius: 4px;">#${cust.sequence} PRODUCTIVE</span>
                            </div>
                            <div style="display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; font-size: 0.78rem; color: #475569;">
                                <strong>Code:</strong> <span>${cust.partner_code || 'N/A'}</span>
                                <strong>Order Ref:</strong> <span>${cust.pos_reference}</span>
                                <strong>Bill Time:</strong> <span><i class="fa-regular fa-clock"></i> ${cust.time}</span>
                                <strong>Items Sold:</strong> <span>${cust.items_count} items</span>
                                <strong>Order Value:</strong> <span><strong>${formatCurrency(cust.order_value)}</strong></span>
                                ${cust.return_items_count > 0 ? `
                                    <strong style="color: #dc2626;">Returns:</strong> <span style="color: #dc2626;">${cust.return_items_count} items (-${formatCurrency(cust.return_value)})</span>
                                ` : ''}
                                <strong>Net Total:</strong> <span style="color: #10b981; font-weight: 700;">${formatCurrency(cust.net_total)}</span>
                                <strong>Payment:</strong> <span>${cust.payment_breakdown.join('<br>') || cust.payment_method}</span>
                                ${cust.mobile ? `<strong>Mobile:</strong> <span><a href="tel:${cust.mobile}" style="color: #2563eb; text-decoration: none;"><i class="fa-solid fa-phone"></i> ${cust.mobile}</a></span>` : ''}
                            </div>
                        </div>
                    `;
                } else if (cust.status === 'unproductive') {
                    popupContent = `
                        <div style="font-family: 'Plus Jakarta Sans', sans-serif; padding: 10px 14px; min-width: 240px; line-height: 1.5; color: #0f172a;">
                            <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #ef4444; padding-bottom: 6px; margin-bottom: 8px;">
                                <h4 style="margin: 0; font-size: 0.95rem; font-weight: 700; color: #0f172a;">${cust.partner_name}</h4>
                                <span style="background-color: #fef2f2; color: #991b1b; font-size: 0.68rem; font-weight: 700; padding: 2px 6px; border-radius: 4px;">UNPRODUCTIVE</span>
                            </div>
                            <div style="display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; font-size: 0.78rem; color: #475569;">
                                <strong>Code:</strong> <span>${cust.partner_code || 'N/A'}</span>
                                <strong>Reason:</strong> <span style="color: #dc2626; font-weight: 700;">${cust.reason}</span>
                                ${cust.details ? `<strong>Details:</strong> <span>${cust.details}</span>` : ''}
                                <strong>Logged Time:</strong> <span><i class="fa-regular fa-clock"></i> ${cust.time}</span>
                                ${cust.mobile ? `<strong>Mobile:</strong> <span><a href="tel:${cust.mobile}" style="color: #2563eb; text-decoration: none;"><i class="fa-solid fa-phone"></i> ${cust.mobile}</a></span>` : ''}
                            </div>
                        </div>
                    `;
                } else {
                    popupContent = `
                        <div style="font-family: 'Plus Jakarta Sans', sans-serif; padding: 10px 14px; min-width: 240px; line-height: 1.5; color: #0f172a;">
                            <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 6px; margin-bottom: 8px;">
                                <h4 style="margin: 0; font-size: 0.95rem; font-weight: 700; color: #0f172a;">${cust.partner_name}</h4>
                                <span style="background-color: #eff6ff; color: #1e40af; font-size: 0.68rem; font-weight: 700; padding: 2px 6px; border-radius: 4px;">MISSED</span>
                            </div>
                            <div style="display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; font-size: 0.78rem; color: #475569;">
                                <strong>Code:</strong> <span>${cust.partner_code || 'N/A'}</span>
                                <strong>Route:</strong> <span>${cust.route_name || summary.route_name}</span>
                                <strong>Status:</strong> <span style="color: #2563eb; font-weight: 600;">Not visited on this date</span>
                                ${cust.address ? `<strong>Address:</strong> <span>${cust.address}</span>` : ''}
                                ${cust.mobile ? `<strong>Mobile:</strong> <span><a href="tel:${cust.mobile}" style="color: #2563eb; text-decoration: none;"><i class="fa-solid fa-phone"></i> ${cust.mobile}</a></span>` : ''}
                            </div>
                        </div>
                    `;
                }

                const infowindow = new google.maps.InfoWindow({ content: popupContent });

                const handleMarkerClick = () => {
                    closeAllInfoWindows();
                    infowindow.open(map, marker);
                    highlightSidebarCard(index);
                };

                marker.addListener('click', handleMarkerClick);
                labelMarker.addListener('click', handleMarkerClick);

                marker.addListener('mouseover', () => {
                    if (!labelMarker.getVisible()) {
                        labelMarker.setVisible(true);
                    }
                });
                marker.addListener('mouseout', () => {
                    if (labelMode === 'billed_only' && cust.status !== 'productive') {
                        labelMarker.setVisible(false);
                    } else if (labelMode === 'none') {
                        labelMarker.setVisible(false);
                    }
                });

                markers.push({
                    marker,
                    labelMarker,
                    infowindow,
                    status: cust.status,
                    index
                });
            });

            // 3. Polyline for Productive orders
            polylines.forEach(p => p.setMap(null));
            polylines = [];

            if (productiveCoords.length > 1) {
                for (let i = 0; i < productiveCoords.length - 1; i++) {
                    const legPolyline = new google.maps.Polyline({
                        path: [productiveCoords[i], productiveCoords[i + 1]],
                        geodesic: true,
                        strokeColor: '#38bdf8',
                        strokeOpacity: 0.9,
                        strokeWeight: 4,
                        icons: [{
                            icon: {
                                path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                                strokeColor: '#0284c7',
                                fillColor: '#ffffff',
                                fillOpacity: 1,
                                scale: 2.2,
                                strokeWeight: 2
                            },
                            offset: '0%'
                        }],
                        map: map
                    });
                    animatePolylineArrows(legPolyline);
                    polylines.push(legPolyline);
                }

                let totalDist = 0;
                for (let i = 0; i < productiveCoords.length - 1; i++) {
                    totalDist += calculateDistance(
                        productiveCoords[i].lat, productiveCoords[i].lng,
                        productiveCoords[i + 1].lat, productiveCoords[i + 1].lng
                    );
                }
                const distNum = document.getElementById('route-distance-num');
                const distBadge = document.getElementById('route-distance-badge');
                if (distNum) distNum.innerText = totalDist.toFixed(1);
                if (distBadge) distBadge.style.display = 'inline-block';

                const dirBtn = document.getElementById('btn-google-directions');
                if (dirBtn) {
                    dirBtn.disabled = false;
                    dirBtn.style.opacity = '1';
                    dirBtn.style.cursor = 'pointer';
                }
            }

            if (hasCoordinates) {
                map.fitBounds(bounds);
                const listener = google.maps.event.addListener(map, "idle", () => {
                    if (map.getZoom() > 16) map.setZoom(16);
                    google.maps.event.removeListener(listener);
                });
            }
        }

        function animatePolylineArrows(line) {
            let count = 0;
            window.setInterval(() => {
                count = (count + 1) % 100;
                const icons = line.get('icons');
                if (icons && icons[0]) {
                    icons[0].offset = count + '%';
                    line.set('icons', icons);
                }
            }, 45);
        }

        function closeAllInfoWindows() {
            markers.forEach(item => item.infowindow.close());
        }

        function highlightSidebarCard(index) {
            document.querySelectorAll('.customer-card').forEach(el => el.classList.remove('active'));
            const activeEl = document.getElementById('card-' + index);
            if (activeEl) {
                activeEl.classList.add('active');
                activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }

        function openGoogleDirections() {
            const productiveWithCoords = customers.filter(c => c.status === 'productive' && c.lat !== null && c.lng !== null);
            if (productiveWithCoords.length === 0) return;

            const origin = `${productiveWithCoords[0].lat},${productiveWithCoords[0].lng}`;
            const destination = `${productiveWithCoords[productiveWithCoords.length - 1].lat},${productiveWithCoords[productiveWithCoords.length - 1].lng}`;

            let url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}`;
            if (productiveWithCoords.length > 2) {
                const waypoints = productiveWithCoords.slice(1, -1).map(c => `${c.lat},${c.lng}`).join('|');
                url += `&waypoints=${encodeURIComponent(waypoints)}`;
            }
            window.open(url, '_blank');
        }

        // Run UI Initialization immediately on page load
        document.addEventListener('DOMContentLoaded', () => {
            initDashboardTheme();
            renderSummaryStats();
            renderSidebarCards();
        });
    </script>
    <script src="https://maps.googleapis.com/maps/api/js?key=__API_KEY__&callback=initMap" async defer></script>
</body>
</html>"""
