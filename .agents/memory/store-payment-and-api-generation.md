---
name: Store payment and API generation
description: Store payment constraints and an Orval export collision that affects this workspace.
---

## Payment gate
Keep checkout on the custom backend, but treat orders as unpaid requests until a supported payment provider is configured and verifies payment. The user later named Paystack, but no payment provider was connected and supported integration options were dismissed.

**Why:** The user first deferred Paystack, then requested it for the store; this workspace’s supported payment flow does not provide Paystack, so fulfillment must remain blocked until an allowed provider is chosen.

**How to apply:** Do not add arbitrary payment URLs or credentials to the admin database. When a supported provider is selected, require server-side payment verification before changing payment state or enabling fulfillment.

## Transactional email
The user selected Send Liberty for transactional mail. Send Liberty uses a server-side REST request with its API key; sender identity is store-specific.

**Why:** The user named Send Liberty as the store’s email provider and chose to proceed without a Replit integration.

**How to apply:** Keep the API key in Replit Secrets, keep sender settings in the authenticated admin panel, and never expose credentials to browser code.

## API type generation
After Orval generates the Zod package, export generated API schemas directly and expose generated TypeScript model types through the `ApiTypes` namespace to avoid duplicate path-parameter exports.

**Why:** Orval's split Zod output and API types both export names such as `GetOrderParams`, which breaks the shared barrel typecheck.

**How to apply:** Keep the post-generation barrel step in the API-spec codegen command and run the workspace library typecheck after regeneration.
