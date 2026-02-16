from odoo import models, fields



class SalesDiscountLines(models.Model):
    _name = "sales.discount.lines"
    _description = "Sales Discount Lines"

    discount_percentage = fields.Float(string="Discount Percentage")
    required_amount = fields.Float(string="Required Amount")
    formula = fields.Selection(
        selection=[
            ('equal', 'Equal'),
            ('greater', 'Greater')
        ],
        string="Formula",
        default='equal'
    )
    partner_id = fields.Many2one(comodel_name='res.partner', string="Partner")