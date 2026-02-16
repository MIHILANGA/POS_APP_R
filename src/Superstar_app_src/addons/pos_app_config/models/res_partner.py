from odoo import models, fields, api
import re


class ResPartner(models.Model):
    _inherit = "res.partner"

    allowed_assortment_id = fields.Many2one(
        comodel_name='pos.free.issue',
        string="Allowed Assortment",
        help="Allowed assortments for this partner in POS app"
    )
    route_id = fields.Many2one('res.route', string="Route")
    discount_precentage = fields.Float(
        string="Discount Percentage",
        help="Default discount percentage for this partner in POS app"
    )
    sales_discount_line_ids = fields.One2many(
        comodel_name='sales.discount.lines',
        inverse_name='partner_id',
        string="Sales Discount Lines"
    )

    customer_code = fields.Char(
        string='Customer Code',
        readonly=True,
        copy=False,
        help='Auto-generated customer code based on user assigned route'
    )
    address_code = fields.Char(string='Address Code')
    street_custom = fields.Char(string='Street')
    village_name = fields.Char(string='Village Name')
    city_custom = fields.Char(string='City')
    google_location = fields.Char(string='Google Location')
    shop_front_photo = fields.Binary(string='Shop Front Photo')
    shop_front_photo_filename = fields.Char(string='Photo Filename')

    @api.model
    def create(self, vals):
        if vals.get('is_company', False) or vals.get('customer_rank', 0) > 0:
            if not vals.get('customer_code'):
                vals['customer_code'] = self._generate_customer_code_from_route()
        return super(ResPartner, self).create(vals)

    def _generate_customer_code_from_route(self):
        current_user = self.env.user
        route_name = None

        pos_session = self.env['pos.session'].search([
            ('user_id', '=', current_user.id),
            ('state', '=', 'opened')
        ], limit=1)

        if pos_session and hasattr(pos_session.config_id, 'session_route_id') and pos_session.config_id.session_route_id:
            route_name = pos_session.config_id.session_route_id.name
        else:
            pos_config = self.env['pos.config'].search([], limit=1)
            if pos_config and hasattr(pos_config, 'session_route_id') and pos_config.session_route_id:
                route_name = pos_config.session_route_id.name
            else:
                default_route = self.env['res.route'].search([], limit=1)
                if default_route:
                    route_name = default_route.name
                else:
                    route_name = current_user.name or 'DEFAULT'

        if not route_name:
            route_name = 'DEFAULT'

        words = re.findall(r'\b\w', route_name.upper())
        short_code = ''.join(words)[:3]

        if len(short_code) < 2:
            short_code = route_name[:3].upper()

        existing_codes = self.search([
            ('customer_code', 'like', short_code + '%')
        ])

        if not existing_codes:
            return short_code + '0001'

        max_num = 0
        for partner in existing_codes:
            if partner.customer_code and len(partner.customer_code) >= len(short_code) + 4:
                try:
                    num_part = partner.customer_code[len(short_code):]
                    if num_part.isdigit():
                        max_num = max(max_num, int(num_part))
                except (ValueError, IndexError):
                    continue

        return short_code + str(max_num + 1).zfill(4)

    def write(self, vals):
        result = super(ResPartner, self).write(vals)

        for record in self:
            if (vals.get('customer_rank', 0) > 0 or record.customer_rank > 0) and not record.customer_code:
                record.customer_code = self._generate_customer_code_from_route()

        return result
