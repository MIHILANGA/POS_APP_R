from odoo import models, fields



class CustomerNotVisitReasons(models.Model):
    _name = "customer.not.visit.reasons"
    _description = "Customer Not Visit Reasons"

    customer_id = fields.Many2one('res.partner', string="Customer")
    reason_id = fields.Many2one('not.visiting.reasons', string="Reason")
    addtional_details = fields.Text(string="Additional Details")