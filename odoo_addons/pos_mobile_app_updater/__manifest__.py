{
    'name': 'POS Mobile App Updater',
    'version': '18.0.1.0.0',
    'category': 'Point of Sale',
    'summary': 'Manage and distribute APK updates for POS Mobile App over-the-air (OTA)',
    'description': """
POS Mobile App In-App Updater
=============================
- Upload new APK releases with version code, version name, and release notes.
- Mark releases as mandatory or optional.
- Track download counts and file sizes.
- Exposes secure API endpoints for mobile app update checks and direct APK streaming/download.
    """,
    'author': 'CygnusOne',
    'maintainer': 'Miyuru Mihilanga',
    'depends': [
        'base',
        'point_of_sale',
    ],
    'data': [
        'security/ir.model.access.csv',
        'views/pos_app_version_views.xml',
        'views/menu_views.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
    'license': 'LGPL-3',
}
