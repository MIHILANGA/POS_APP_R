import logging
from odoo import models, api

_logger = logging.getLogger(__name__)


class PosOrder(models.Model):
    _inherit = 'pos.order'

    @api.model
    def auto_reconcile_refund_with_invoices(self, pos_order_id, invoice_move_ids):
        """
        Auto-reconcile a POS refund credit note with one or more customer invoices.

        Called from the mobile POS app after a cash-refund order is synced.
        Internally it does the same thing as clicking the "Add" button in the
        Odoo outstanding-debits widget on the credit note form view.

        Args:
            pos_order_id  (int):       Odoo ID of the POS refund order.
            invoice_move_ids (list):   List of account.move IDs (invoices) to
                                       reconcile the credit note against.
        Returns:
            dict: {
                success          (bool),
                reconciled       (int)   – number of invoices actually reconciled,
                credit_note_id   (int),
                credit_note_name (str),
                errors           (list[str]),
            }
        """
        _logger.info(
            'POS auto-reconcile started: pos_order=%s  invoices=%s',
            pos_order_id, invoice_move_ids,
        )

        try:
            order = self.browse(int(pos_order_id))
            if not order.exists():
                return {'success': False, 'error': 'POS order %s not found' % pos_order_id}

            credit_note = order.account_move
            if not credit_note:
                return {'success': False, 'error': 'No credit note linked to POS order %s' % pos_order_id}

            if credit_note.state != 'posted':
                return {
                    'success': False,
                    'error': 'Credit note %s is not posted yet (state: %s). Retry later.' % (
                        credit_note.name, credit_note.state,
                    ),
                }

            _logger.info(
                'POS auto-reconcile: credit note=%s (%s)', credit_note.id, credit_note.name
            )

            reconciled_count = 0
            errors = []

            # Receivable / payable account types that need reconciliation
            rec_types = ('asset_receivable', 'liability_payable')

            for raw_move_id in (invoice_move_ids or []):
                # invoice_move_ids elements may arrive as int or [int, str] from older app versions
                move_id = raw_move_id[0] if isinstance(raw_move_id, (list, tuple)) else int(raw_move_id)

                invoice = self.env['account.move'].browse(move_id)
                if not invoice.exists():
                    errors.append('Invoice %s not found' % move_id)
                    continue

                try:
                    # Lines on the credit note that can still be reconciled
                    credit_lines = credit_note.line_ids.filtered(
                        lambda l: l.account_id.account_type in rec_types
                        and not l.reconciled
                        and l.amount_residual != 0.0
                    )

                    # Lines on the invoice that can still be reconciled
                    invoice_lines = invoice.line_ids.filtered(
                        lambda l: l.account_id.account_type in rec_types
                        and not l.reconciled
                        and l.amount_residual != 0.0
                    )

                    if not credit_lines:
                        msg = 'No unreconciled receivable lines on credit note %s' % credit_note.name
                        _logger.warning('POS auto-reconcile: %s', msg)
                        errors.append(msg)
                        continue

                    if not invoice_lines:
                        msg = 'No unreconciled receivable lines on invoice %s' % invoice.name
                        _logger.warning('POS auto-reconcile: %s', msg)
                        errors.append(msg)
                        continue

                    (credit_lines | invoice_lines).reconcile()
                    reconciled_count += 1
                    _logger.info(
                        'POS auto-reconcile: ✅ reconciled %s  ←→  %s',
                        credit_note.name, invoice.name,
                    )

                except Exception as line_err:
                    msg = 'Error reconciling credit note %s with invoice %s: %s' % (
                        credit_note.name, move_id, str(line_err),
                    )
                    _logger.exception('POS auto-reconcile error: %s', msg)
                    errors.append(msg)

            return {
                'success': reconciled_count > 0,
                'reconciled': reconciled_count,
                'credit_note_id': credit_note.id,
                'credit_note_name': credit_note.name,
                'errors': errors,
            }

        except Exception as e:
            _logger.exception('POS auto-reconcile unexpected error')
            return {'success': False, 'error': str(e)}
