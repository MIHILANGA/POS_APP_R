{
    'name': 'POS Free Issue',
    'version': '1.0',
    'category': 'Point of Sale',
    'summary': 'Manage Free Issue Products',
    'description': '',
    'author': 'cygnusone',
    'webiste': ['www.cygnusonesl.com'],
    'depends': ['base', 'point_of_sale', 'mail'],
    'data': [
        'security/ir.model.access.csv',
        'views/free_issue_views.xml'
    ], 
    
    'assets': {
        'point_of_sale._assets_pos': [
            'pos_free_issue/static/src/xml/payment_screen.xml',
            'pos_free_issue/static/src/xml/receipt.xml',
            'pos_free_issue/static/src/xml/free_issue.xml',
            'pos_free_issue/static/src/css/style.css',
            'pos_free_issue/static/src/js/payment_screen.js',
            'pos_free_issue/static/src/js/free_issue.js',
        
        ]
    },
    
    'installable': True,
    'licence': 'LGPL-3'
    
}