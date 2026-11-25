from odoo import models, fields, api
import html

class ResPartner(models.Model):
    _inherit = 'res.partner'

    google_map_preview = fields.Html(
        string='Map Preview',
        compute='_compute_google_map_preview',
        sanitize=False
    )

    @api.depends('google_location')
    def _compute_google_map_preview(self):
        route_map_model = self.env['pos.order.route.map']
        for partner in self:
            location_str = partner.google_location
            lat_lng = route_map_model._extract_coordinates(location_str) if location_str else None
            
            if not lat_lng:
                partner.google_map_preview = False
                continue

            api_key = self.env['ir.config_parameter'].sudo().get_param('pos_order_route_map.google_maps_api_key', '')
            if not api_key:
                partner.google_map_preview = '<div style="color: #64748b; font-size: 0.85rem; padding: 10px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; margin-top: 8px;">Google Maps API Key is not configured.</div>'
                continue

            lat, lng = lat_lng
            html_content = f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <style>
        body, html, #map {{
            margin: 0;
            padding: 0;
            width: 100%;
            height: 100%;
            overflow: hidden;
        }}
    </style>
</head>
<body>
    <div id="map"></div>
    <script>
        function initMap() {{
            const latLng = {{ lat: {lat}, lng: {lng} }};
            const map = new google.maps.Map(document.getElementById('map'), {{
                zoom: 15,
                center: latLng,
                mapTypeControl: false,
                streetViewControl: false,
                fullscreenControl: true,
                zoomControl: true
            }});
            new google.maps.Marker({{
                position: latLng,
                map: map,
                title: "{html.escape(partner.name or '')}"
            }});
        }}
    </script>
    <script src="https://maps.googleapis.com/maps/api/js?key={api_key}&callback=initMap" async defer></script>
</body>
</html>"""
            escaped_html = html.escape(html_content)
            partner.google_map_preview = f'<iframe srcdoc="{escaped_html}" style="width: 100%; height: 450px; border: 1px solid #cbd5e1; border-radius: 8px; margin-top: 8px;"></iframe>'
