from odoo import models, fields


class PosSessionRoot(models.Model):
    _name = 'pos.session.route'
    _description = 'POS Session Route assign model'

    session_id = fields.Many2one('pos.config', string="Session", required=True, ondelete='cascade')
    route_id = fields.Many2one('res.route', string="Route", required=True)

    def assign_session_route(self):
        for rec in self:
            rec.session_id.session_route_id = rec.route_id