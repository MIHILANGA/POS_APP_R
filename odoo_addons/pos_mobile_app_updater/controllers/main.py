import json
import base64
from odoo import http
from odoo.http import request, Response

class PosAppUpdateController(http.Controller):

    @http.route([
        '/pos_app/check_update',
        '/pos_app/version/latest'
    ], type='http', auth='public', methods=['GET', 'POST'], csrf=False)
    def check_update_http(self, **kwargs):
        """HTTP endpoint to check latest version (returns standard JSON)."""
        return self._build_version_json_response()

    def _get_accurate_file_size(self, release):
        """Helper to get accurate file size in MB from release or ir.attachment."""
        file_size_mb = release.apk_file_size or 0.0
        if file_size_mb <= 0:
            attachment = request.env['ir.attachment'].sudo().search([
                ('res_model', '=', 'pos.app.version'),
                ('res_id', '=', release.id),
                ('res_field', '=', 'apk_file'),
            ], limit=1)
            if attachment:
                size_bytes = attachment.file_size or (len(attachment.raw) if attachment.raw else 0)
                if size_bytes:
                    file_size_mb = round(size_bytes / (1024.0 * 1024.0), 2)
                    try:
                        release.sudo().write({'apk_file_size': file_size_mb})
                    except Exception:
                        pass
        return file_size_mb

    @http.route('/pos_app/check_update_json', type='json', auth='public', methods=['POST'], csrf=False)
    def check_update_jsonrpc(self, **kwargs):
        """JSON-RPC endpoint for version check."""
        latest = request.env['pos.app.version'].sudo().search(
            [('is_active', '=', True)],
            order='version_code desc, id desc',
            limit=1
        )
        if not latest:
            return {'status': 'no_release', 'has_update': False}

        base_url = request.env['ir.config_parameter'].sudo().get_param('web.base.url', '')
        db_param = request.db or request.httprequest.args.get('db') or request.session.db or ''
        db_query = f"?db={db_param}" if db_param else ""
        download_url = f"{base_url}/pos_app/download/{latest.id}{db_query}"

        file_size_mb = self._get_accurate_file_size(latest)

        return {
            'status': 'success',
            'has_update': True,
            'id': latest.id,
            'name': latest.name,
            'version_name': latest.version_name,
            'version_code': latest.version_code,
            'release_notes': latest.release_notes or '',
            'is_mandatory': bool(latest.is_mandatory),
            'apk_url': download_url,
            'apk_filename': latest.apk_filename or 'pos_app.apk',
            'file_size_mb': file_size_mb,
            'published_date': str(latest.published_date) if latest.published_date else '',
        }

    def _build_version_json_response(self):
        latest = request.env['pos.app.version'].sudo().search(
            [('is_active', '=', True)],
            order='version_code desc, id desc',
            limit=1
        )
        if not latest:
            data = {'status': 'no_release', 'has_update': False}
            return Response(
                json.dumps(data),
                content_type='application/json;charset=utf-8',
                status=200
            )

        db_param = request.db or request.httprequest.args.get('db') or request.session.db or ''
        db_query = f"?db={db_param}" if db_param else ""

        file_size_mb = self._get_accurate_file_size(latest)

        data = {
            'status': 'success',
            'has_update': True,
            'id': latest.id,
            'name': latest.name,
            'version_name': latest.version_name,
            'version_code': latest.version_code,
            'release_notes': latest.release_notes or '',
            'is_mandatory': bool(latest.is_mandatory),
            'apk_url': f'/pos_app/download/{latest.id}{db_query}',
            'apk_filename': latest.apk_filename or 'pos_app.apk',
            'file_size_mb': file_size_mb,
            'published_date': str(latest.published_date) if latest.published_date else '',
        }
        return Response(
            json.dumps(data),
            content_type='application/json;charset=utf-8',
            status=200
        )

    @http.route([
        '/pos_app/download_apk',
        '/pos_app/download/<int:version_id>',
        '/pos_app/download/<version_id>'
    ], type='http', auth='public', methods=['GET', 'POST'], csrf=False)
    def download_apk(self, version_id=None, **kwargs):
        """Stream and download the APK binary file."""
        version_env = request.env['pos.app.version'].sudo()
        release = None
        if version_id:
            try:
                v_id = int(version_id)
                release = version_env.browse(v_id)
            except (ValueError, TypeError):
                release = None

        if not release or not release.exists():
            release = version_env.search(
                [('is_active', '=', True)],
                order='version_code desc, id desc',
                limit=1
            )

        if not release or not release.exists():
            return Response("APK release record not found", status=404)

        # 1. Look up the binary from ir.attachment
        content = None
        attachment = request.env['ir.attachment'].sudo().search([
            ('res_model', '=', 'pos.app.version'),
            ('res_id', '=', release.id),
            ('res_field', '=', 'apk_file'),
        ], limit=1)

        if attachment:
            if attachment.raw:
                content = attachment.raw
            elif attachment.datas:
                try:
                    content = base64.b64decode(attachment.datas)
                except Exception:
                    content = attachment.datas

        # 2. Fallback to model field with bin_size=False
        if not content and release.apk_file:
            apk_data = release.with_context(bin_size=False).apk_file
            if apk_data:
                try:
                    content = base64.b64decode(apk_data)
                except Exception:
                    content = apk_data if isinstance(apk_data, bytes) else str(apk_data).encode('utf-8')

        if not content:
            return Response("APK binary file not found on server", status=404)

        try:
            # Increment download statistics
            release.sudo().write({'download_count': release.download_count + 1})
        except Exception:
            pass

        filename = release.apk_filename or f"pos_app_v{release.version_name}.apk"
        if not filename.endswith('.apk'):
            filename = f"{filename}.apk"

        headers = [
            ('Content-Type', 'application/vnd.android.package-archive'),
            ('Content-Disposition', f'attachment; filename="{filename}"'),
            ('Content-Length', str(len(content))),
            ('Cache-Control', 'no-cache, no-store, must-revalidate'),
        ]
        return request.make_response(content, headers=headers)

