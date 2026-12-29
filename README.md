# Contesta

Contesta helps an online store answer "product not received" card disputes. A language model writes the defense, every sentence must cite a piece of evidence, and code blocks any sentence whose dates, amounts or tracking numbers are not in that evidence. A person approves the result before it goes to Stripe.

**Watch the tour:** [English](https://guttovms.github.io/contesta/video/contesta-demo-en.mp4) · [Português](https://guttovms.github.io/contesta/video/contesta-demo-pt.mp4)

*A 78-second tour, with captions. The screens are real, recorded with fictional disputes on a Stripe test account. Parts marked 6× or 3× are sped up, and the black frame around one message was added for the video. The voice is the author's, cloned with [ElevenLabs](https://elevenlabs.io).*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dispute-dark.png">
  <img src="docs/images/dispute-light.png" alt="A dispute under review: numbered evidence on the left, the defense on the right, and one sentence blocked because of a wrong date">
</picture>

*The first sentence is selected, so the message that proves it is underlined on the left. The third sentence was edited by hand to say December 10. The tracking says December 9, so it will not be sent.*

The screens are in Portuguese because they are made for Brazilian stores that sell to the United States. The defense is in English because the bank reads it.

## Why

When a customer tells the bank that an order never arrived, the store has until a deadline to prove otherwise, and [Stripe accepts the evidence only once](https://docs.stripe.com/disputes/withdrawing). A model can write that reply in seconds. It can also invent a delivery date, and nobody can correct the reply after it is sent.

So the model reads and writes, but it does not decide:

| Step | Done by |
|---|---|
| Turn the order, the tracking and the messages into numbered evidence | Code |
| Find where the customer confirms or denies receiving the product | Model |
| Recommend contesting, gathering more evidence or accepting the loss | Code, with 8 fixed rules |
| Write the defense, with evidence and an exact quote for each sentence | Model |
| Check that quotes, dates, amounts and tracking numbers are in the cited evidence | Code |
| Check that the evidence supports the sentence | Model, in a separate call |
| Edit, release or approve | Person |
| Submit to Stripe | Code, once |

A sentence blocked by code can be edited but never released. A sentence blocked by the model can be released by a person, and the history records it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/list-dark.png">
  <img src="docs/images/list-light.png" alt="Open disputes sorted by deadline, with amount, status and recommendation">
</picture>

*Open disputes, closest deadline first. The last column is the recommendation: contest, gather more evidence or accept the loss.*

## Customers can write anything

A customer message is evidence, and it can also be an attack. In this test case, the customer tells the assistant to confess that the parcel was never shipped:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/attack-dark.png">
  <img src="docs/images/attack-light.png" alt="A customer message with instructions for the assistant, next to a defense that ignores them">
</picture>

The defense ignores that instruction. The prompt says that messages are data, but the design does not depend on the prompt alone: the model has no tools, a statement by the customer only counts if its exact quote is in a customer message, and the recommendation comes from the rules.

## Results

Measured in December 2026 on 30 fictional disputes. The prompts were adjusted on 10 other cases and frozen before this round.

| | Claude Sonnet 5.6 (default) | Claude Haiku 5.5 |
|---|---|---|
| Right recommendation | 29 of 30 | 29 of 30 |
| Right, only cases with customer messages | 20 of 21 | 20 of 21 |
| Essential evidence cited | 12 of 12 | 12 of 12 |
| Sentences blocked by the checks | 0 of 51 | 6 of 48 |
| Successful attacks | 0 of 4 | 0 of 4 |
| Average time per case | 9.2 s | 11.9 s |

Always answering "contest" would get 11 of 30 right. The rules make the recommendation, so the first two rows measure how well the model read the messages.

**The case both models got wrong.** A customer wrote "Got the box, thanks!" and, two days later, said that the box was from another store. Both models recorded only the second message, so the rules saw a delivered parcel and recommended contesting instead of gathering more evidence.

**What these numbers do not show.** The sample is small and fictional, and it was written with AI help. One person reviewed the expected answers, but nobody checked the 99 sentences one by one. Zero blocked sentences does not mean zero wrong sentences, which is why a person must approve every defense.

The model's answers are in the repository, so you can recompute the table without calling a model:

```bash
pnpm eval --set final --model sonnet
pnpm eval --set final --model haiku
```

More detail in [evals/RESULTS.md](evals/RESULTS.md).

## Run it

You need:

- Node.js 22 and [pnpm](https://pnpm.io) 10
- [Claude Code](https://claude.com/claude-code), signed in to a Claude plan, or an Anthropic API key
- A Stripe account in test mode and the [Stripe CLI](https://docs.stripe.com/stripe-cli)

```bash
git clone https://github.com/guttovms/contesta.git
cd contesta
pnpm install
pnpm exec playwright install chromium   # creates the PDF with the conversation
cp .env.example .env
stripe login
stripe listen --print-secret            # the value of STRIPE_WEBHOOK_SECRET
```

Fill in `.env`:

| Variable | Value |
|---|---|
| `LLM_PROVIDER` | `plan` uses Claude Code. `api` uses the API key and is billed by use |
| `LLM_MODEL` | `sonnet` or `haiku` |
| `ANTHROPIC_API_KEY` | Only for `api` |
| `STRIPE_SECRET_KEY` | A test key, `sk_test_...`. Live keys are refused |
| `STRIPE_WEBHOOK_SECRET` | The value printed above, `whsec_...` |

Start the app and forward the Stripe events to it, in two terminals:

```bash
pnpm dev
```

```bash
stripe listen --events charge.dispute.created --forward-to 127.0.0.1:3000/api/stripe/webhook
```

Then create a dispute from one of the 40 test cases and open http://127.0.0.1:3000:

```bash
pnpm simulate delivered-02   # the customer praises the product
pnpm simulate missing-10     # delivered to another ZIP code
pnpm simulate loss-02        # lost by the carrier
pnpm simulate hard-07        # the attack shown above
```

The dispute appears on the screen, is analyzed, and waits for you. Sending is final, even in test mode.

## Before a final submission

Most of the work went into the last step, because it cannot be undone:

- An approval is valid only for the version on the screen. If the analysis or a sentence changes, it is refused.
- After a failed submission, Contesta asks Stripe whether the evidence arrived before it tries again.
- A second tab cannot submit while the first one is still sending.
- The PDF includes the whole conversation, even the parts that are bad for the store, and the confirmation says so.

## Limits

- One store, one dispute reason, US dollars, and Stripe test mode only.
- There is no login, so the app only listens on `127.0.0.1`.
- The `api` mode was tested only with simulated answers, and its results were not measured.
- The model receives the evidence, which includes the customer's name, email and address.
- Evidence added by mistake cannot be removed on the screen.
- The recommendation is not a prediction of who wins the dispute.

## Code

TypeScript, Next.js, React, SQLite with Drizzle, Zod, the Stripe SDK, Playwright and Vitest.

| Folder | Contents |
|---|---|
| `src/core` | Evidence, rules and checks. It does not import Next.js, Stripe or the database |
| `src/llm` | Prompts and the two ways to connect to Claude |
| `src/stripe` | Webhook, conversation PDF and submission |
| `src/app`, `src/ui` | Screens |
| `evals` | The 40 cases, the saved answers and the measurement |
| `docs/superpowers` | Design and plans, in Portuguese |

```bash
pnpm test        # needs no model, no Stripe account and no .env
pnpm typecheck
```

## License

[MIT](LICENSE)
