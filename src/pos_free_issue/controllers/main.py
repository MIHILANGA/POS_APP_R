from odoo import http
from odoo.http import request

class FreeIssueController(http.Controller):

    @http.route('/pos/free_issues', type='json', auth='public')
    def get_free_issues(self, **kwargs):
        free_issues = request.env['free.issue.line'].sudo().search_read(
            fields=['id', 'product_id', 'description', 'min_quantity', 'free_quantity']
        )
        return free_issues
