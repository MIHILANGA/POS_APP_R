from odoo import models, fields, api, _
from odoo.exceptions import ValidationError

class PosAppVersion(models.Model):
    _name = 'pos.app.version'
    _description = 'POS Mobile App Version'
    _order = 'version_code desc, id desc'

    name = fields.Char(string='Release Title', required=True, default='New App Release')
    version_name = fields.Char(string='Version Name', required=True, default='8.0.0', help='Display version, e.g. 8.0.1')
    version_code = fields.Integer(string='Version Code', required=True, default=12, help='Numeric version, must be greater than current app versionCode')
    apk_file = fields.Binary(string='APK File', attachment=True, required=True)
    apk_filename = fields.Char(string='APK Filename', default='pos_app.apk')
    apk_file_size = fields.Float(string='File Size (MB)', compute='_compute_file_size', store=True, readonly=True)
    release_notes = fields.Html(string='Release Notes', help='Details of new features, bug fixes, and improvements')
    is_mandatory = fields.Boolean(string='Mandatory Update', default=False, help='If checked, the mobile app forces user to update before continuing')
    is_active = fields.Boolean(string='Active Release', default=True, help='Only active releases are served to mobile apps')
    published_date = fields.Datetime(string='Published Date', default=fields.Datetime.now)
    download_count = fields.Integer(string='Download Count', default=0, readonly=True)

    @api.onchange('apk_file')
    def _onchange_apk_file(self):
        if self.apk_file:
            # During onchange, self.apk_file contains base64 string
            raw_data = self.apk_file
            if isinstance(raw_data, (bytes, str)):
                size_in_bytes = len(raw_data) * 3.0 / 4.0
                self.apk_file_size = round(size_in_bytes / (1024.0 * 1024.0), 2)

    @api.depends('apk_file')
    def _compute_file_size(self):
        for record in self:
            size_mb = 0.0
            # 1. If record is saved in database, fetch exact size from ir.attachment
            if record.id and not isinstance(record.id, models.NewId):
                attachment = self.env['ir.attachment'].sudo().search([
                    ('res_model', '=', record._name),
                    ('res_id', '=', record.id),
                    ('res_field', '=', 'apk_file'),
                ], limit=1)
                if attachment:
                    size_bytes = attachment.file_size or (len(attachment.raw) if attachment.raw else 0)
                    if size_bytes:
                        size_mb = round(size_bytes / (1024.0 * 1024.0), 2)

            # 2. If attachment lookup returned 0 or record not yet saved:
            if not size_mb and record.apk_file:
                # Disable bin_size to ensure we don't just get human-readable string length
                apk_data = record.with_context(bin_size=False).apk_file
                if apk_data:
                    apk_str = str(apk_data)
                    # Check if bin_size representation leaked (e.g. '52.3 Mb')
                    if any(u in apk_str for u in ['Mb', 'Kb', 'bytes', 'MB', 'KB']):
                        import re
                        m = re.search(r'([\d.]+)\s*([a-zA-Z]+)', apk_str)
                        if m:
                            num = float(m.group(1))
                            unit = m.group(2).lower()
                            if unit.startswith('k'):
                                size_mb = round(num / 1024.0, 2)
                            elif unit.startswith('g'):
                                size_mb = round(num * 1024.0, 2)
                            else:
                                size_mb = round(num, 2)
                    elif isinstance(apk_data, (bytes, str)):
                        size_bytes = len(apk_data) * 3.0 / 4.0
                        size_mb = round(size_bytes / (1024.0 * 1024.0), 2)

            record.apk_file_size = size_mb

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for record in records:
            if record.apk_file and not record.apk_file_size:
                record._compute_file_size()
        return records

    def write(self, vals):
        res = super().write(vals)
        if 'apk_file' in vals:
            for record in self:
                record._compute_file_size()
        return res

    def action_recompute_file_size(self):
        """Action button to manually recompute file size from attachment"""
        for record in self:
            record._compute_file_size()
        return True

    @api.constrains('version_code')
    def _check_version_code(self):
        for record in self:
            if record.version_code <= 0:
                raise ValidationError(_("Version Code must be a positive integer greater than 0."))

    def action_download_apk(self):
        self.ensure_one()
        return {
            'type': 'ir.actions.act_url',
            'url': f'/pos_app/download/{self.id}',
            'target': 'self',
        }

