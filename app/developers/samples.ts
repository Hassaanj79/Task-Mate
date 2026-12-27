// What the page shows to copy.

export const customerSamples = (base: string) => [
  {
    name: "cURL",
    code: `curl -X POST "${base}/crm/customers" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "account_id": "1042",
    "email": "ann@example.com",
    "name": "Ann Lee",
    "phone": "+1 555 0100",
    "company": "Lee Repairs",
    "plan": "Pro",
    "status": "active",
    "details": { "mrr": 99, "trial_end": "2027-01-31" }
  }'`,
  },
  {
    name: "Node.js",
    code: `// Node 18 or newer. Keep the key in an environment variable.
export async function sendCustomer(customer) {
  const res = await fetch("${base}/crm/customers", {
    method: "POST",
    headers: {
      Authorization: \`Bearer \${process.env.CRM_API_KEY}\`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      account_id: String(customer.accountId),
      email: customer.email,
      name: customer.name || undefined,
      phone: customer.phone || undefined,
      company: customer.businessName || undefined,
      plan: customer.plan,
      status: customer.status,
      details: { mrr: customer.mrr },
    }),
  });
  if (!res.ok) throw new Error(\`\${res.status}: \${await res.text()}\`);
  return res.json();
}`,
  },
  {
    name: "PHP",
    code: `<?php
// Keep the key in an environment variable.
function sendCustomer(array $customer): array {
    $body = [
        'account_id' => (string) $customer['account_id'],
        'email'      => $customer['email'],
        'plan'       => $customer['plan'],
        'status'     => $customer['status'],
        'details'    => ['mrr' => $customer['mrr']],
    ];
    // Leave these out when they're empty.
    foreach (['name', 'phone', 'company'] as $field) {
        if (!empty($customer[$field])) $body[$field] = $customer[$field];
    }

    $ch = curl_init('${base}/crm/customers');
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 30,
        CURLOPT_HTTPHEADER     => [
            'Authorization: Bearer ' . getenv('CRM_API_KEY'),
            'Content-Type: application/json',
        ],
        CURLOPT_POSTFIELDS     => json_encode($body),
    ]);
    $answer = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    if ($status !== 201) throw new Exception("$status: $answer");
    return json_decode($answer, true);
}`,
  },
  {
    name: "Python",
    code: `# pip install requests. Keep the key in an environment variable.
import os
import requests

def send_customer(customer):
    body = {
        "account_id": str(customer["account_id"]),
        "email": customer["email"],
        "plan": customer["plan"],
        "status": customer["status"],
        "details": {"mrr": customer["mrr"]},
    }
    # Leave these out when they're empty.
    for field in ("name", "phone", "company"):
        if customer.get(field):
            body[field] = customer[field]

    res = requests.post(
        "${base}/crm/customers",
        headers={"Authorization": f"Bearer {os.environ['CRM_API_KEY']}"},
        json=body,
        timeout=30,
    )
    if res.status_code != 201:
        raise RuntimeError(f"{res.status_code}: {res.text}")
    return res.json()`,
  },
];

export const BACKFILL = `// Once, for the customers you already have. Uses sendCustomer from above.
const failed = [];
for (const customer of customers) {
  try {
    await sendCustomer(customer); // one at a time
  } catch (error) {
    failed.push({ account: customer.accountId, error: error.message });
  }
}
console.log(\`Sent \${customers.length - failed.length}, failed \${failed.length}\`, failed);`;

export const CANCELLED = `{
  "account_id": "1042",
  "email": "ann@example.com",
  "plan": "Pro",
  "status": "cancelled",
  "details": { "mrr": 0, "cancelled_on": "2027-02-14", "trial_end": null }
}`;

export const ANSWER = `{
  "contact": { "id": "3f2b8c1e-…", "name": "Ann Lee", "email": "ann@example.com", … },
  "company": {
    "id": "9b7a1c2d-…",
    "name": "Lee Repairs",
    "getrepair_org_id": "1042",
    "getrepair": { "mrr": 99, "trial_end": "2027-01-31", "plan": "Pro", "status": "active" },
    …
  }
}`;

export const ERROR = `{
  "error": {
    "code": "invalid_request",
    "message": "email: Invalid email address"
  }
}`;

export const invoiceSample = (base: string) => `curl -X POST "${base}/crm/invoices" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "account_id": "1042",
    "invoices": [
      {
        "id": "in_1001",
        "number": "INV-1001",
        "date": "2027-01-31",
        "amount": 79.99,
        "currency": "USD",
        "status": "paid",
        "paid_date": "2027-01-31",
        "description": "Growth plan, February",
        "url": "https://example.com/invoices/in_1001"
      }
    ]
  }'`;
