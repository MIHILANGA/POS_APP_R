# models/free_issue.py
from odoo import models, fields, api
from datetime import date

class FreeIssue(models.Model):
    _name = 'free.issue'
    _description = 'Free Issue Promotion'
    _order = 'id desc'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    
    name = fields.Char(string="Promotion Name", required=True)
    line_ids = fields.One2many('free.issue.line', 'free_issue_id', string="Rules")
    start_date = fields.Date(string="Start Date", required=True)
    end_date = fields.Date(string="End Date", required=True)
    active = fields.Boolean(default=True, help="Active state of the promotion")
    
    @api.model
    def _check_dates(self):
        today = date.today()
        return self.filtered(lambda r: r.start_date <= today <= r.end_date and r.active)

class FreeIssueLine(models.Model):
    _name = 'free.issue.line'
    _description = 'Free Product Rules'
    
    free_issue_id = fields.Many2one('free.issue', string="Promotion", required=True, ondelete='cascade')
    description = fields.Char(string="Rule Description", required=True)
    min_quantity = fields.Float(string="Minimum Quantity", digits=(12, 2), required=True)
    free_quantity = fields.Float(string="Free Quantity", digits=(12, 2), required=True)
    
    # Using Many2many field for multiple product selection
    product_ids = fields.Many2many('product.product', 'free_issue_product_rel', 'line_id', 'product_id', string="Qualifying Products")