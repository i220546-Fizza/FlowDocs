"""Starting points offered in the builder."""

EXAMPLES = [
    {
        "key": "large-invoice-approval",
        "name": "Large invoices need approval",
        "description": "When an invoice over the amount you choose is created, ask for approval.",
        "definition": {
            "trigger": {"type": "document.created", "doc_type": "invoice"},
            "conditions": [{"field": "total", "op": "gt", "value": "100000"}],
            "actions": [{"type": "request_approval"}],
        },
    },
    {
        "key": "email-on-approval",
        "name": "Email invoices once approved",
        "description": "Send the customer the PDF as soon as an invoice is approved.",
        "definition": {
            "trigger": {"type": "document.approved", "doc_type": "invoice"},
            "actions": [{"type": "email_party"}],
        },
    },
    {
        "key": "due-reminder",
        "name": "Remind before the due date",
        "description": "Email a payment reminder a few days before an unpaid invoice is due.",
        "definition": {
            "trigger": {"type": "invoice.due_soon", "days": 3},
            "actions": [{"type": "email_party"}],
        },
    },
    {
        "key": "quotation-follow-up",
        "name": "Follow up on quotations",
        "description": "Email again if a sent quotation has not led to an order or invoice.",
        "definition": {
            "trigger": {"type": "quotation.unanswered", "days": 5},
            "actions": [{"type": "email_party"}],
        },
    },
    {
        "key": "forward-incoming",
        "name": "Forward received invoices to accounts",
        "description": "Read each invoice you receive and email it to your accounts colleagues.",
        "definition": {
            "trigger": {"type": "incoming.received", "doc_type": "invoice"},
            "actions": [{"type": "forward", "role_id": None}],
        },
    },
]
