from odoo import models, fields


class PosFreeIssue(models.Model):
    _name = "pos.free.issue"
    _description = "Point of Sale Free Issue"
    _inherit = ['mail.thread', 'mail.activity.mixin']

    name = fields.Char(string="Name", required=True)
    line_ids = fields.One2many(comodel_name="pos.free.issue.line", inverse_name="pos_free_issue_id", string="Free Issue Lines")
    note = fields.Text(string="Note", help="Additional information about the free issue")