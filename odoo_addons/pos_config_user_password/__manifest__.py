{
    'name': 'POS Config User Password',
    'version': '1.0',
    'category': 'Sales/Point of Sale',
    'summary': 'Add a password field to POS configuration with restricted access.',
    'author': 'CygnusOne',
    'depends': ['point_of_sale'],
    'data': [
        'security/security_groups.xml',
        'security/ir.model.access.csv',
        'views/pos_config_views.xml',
    ],
    'installable': True,
    'application': False,
    'license': 'LGPL-3',
}
