# Getting Started with the API

Welcome to the API guide. This document walks through authentication, the main endpoints, and a few code examples. **Read it carefully** — getting auth right up front saves time later.

## Authentication

All requests require an API key passed in the `Authorization` header as a bearer token:

```
Authorization: Bearer sk_live_abc123
```

Keys come in two flavors. Test keys (`sk_test_`) never charge real money. Live keys (`sk_live_`) hit your real account. Never commit a live key to version control.

## Rate Limits

Requests are throttled per plan. When you exceed the limit, the API returns an HTTP 429 with a `Retry-After` header telling you how many seconds to wait.

| Plan     | Requests/min | Burst | Monthly quota |
| -------- | ------------ | ----- | ------------- |
| Free     | 60           | 10    | 10,000        |
| Pro      | 600          | 100   | 1,000,000     |
| Enterprise | 6,000      | 1,000 | 100,000,000   |

## Example Request

Here's how to create a charge of $12.50 in Node.js:

```javascript
import { Stripe } from 'stripe';
const stripe = new Stripe(process.env.STRIPE_KEY);

const charge = await stripe.charges.create({
  amount: 1250,
  currency: 'usd',
  source: 'tok_visa',
  description: 'Example charge',
});

console.log(charge.id);
```

The `amount` field is always in the smallest currency unit — cents for USD — so $12.50 becomes 1250. This trips up almost everyone the first time.

## Next Steps

A few things worth doing now:

- Set up webhooks to listen for `charge.succeeded` and `charge.failed` events.
- Add idempotency keys to any charge creation to avoid double-charging on retries.
- Read the [error codes reference](https://example.com/errors) before going to production.
- File versions `v2023-08-01` and newer are pinned per-request, so old integrations keep working.

That's the whole flow. Happy building!
