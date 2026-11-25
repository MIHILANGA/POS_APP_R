from odoo import models, fields, api


class PosCurrentUsage(models.Model):
    _name = "pos.current.usage"
    _description = "POS Current Usage"
    _rec_name = 'pos_config_id'

    pos_config_id = fields.Many2one('pos.config', string="POS Config", required=True)
    assigned_route = fields.Many2one('res.route', string="Assigned Route")

    @api.model
    def refresh_data(self):
        existing = self.search([])
        existing.unlink()
        
        pos_configs = self.env['pos.config'].search([])
        
        created_count = 0
        for config in pos_configs:
            record = self.create({
                'pos_config_id': config.id,
                'assigned_route': config.session_route_id.id if config.session_route_id else False,
            })
            created_count += 1
        
        return {
            'type': 'ir.actions.act_window',
            'name': 'Current Session Usage',
            'res_model': 'pos.current.usage',
            'view_mode': 'list',
            'target': 'current',
        }

    @api.model
    def create_test_data(self):
        self.search([]).unlink()
        
        pos_configs = self.env['pos.config'].search([], limit=1)
        if pos_configs:
            test_record = self.create({
                'pos_config_id': pos_configs[0].id,
                'assigned_route': False,
            })
        
        return {
            'type': 'ir.actions.act_window',
            'name': 'Current Session Usage',
            'res_model': 'pos.current.usage',
            'view_mode': 'list',
            'target': 'current',
        }

