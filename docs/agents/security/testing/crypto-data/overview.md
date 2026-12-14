# Choose the Decision Before the Tool

## Scope and triage

Name the security property, the controlling component and the observation that would contradict the claim. Start with the exact representation and intended consumer. Encoding, encryption, hashing, authentication and concealment answer different questions; tool recognition is not proof of any of them. Record what is controlled, what is observed and what is outside the review. Use local tools and synthetic material; do not submit unknown or sensitive samples to lookup or decoding services.

| If the claim is about…                           | Start with…                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| The meaning of bytes at a cryptographic boundary | [Construction and framing](primitives.md#construction-and-framing) |
| A difference in responses                        | [Differential evidence](oracles.md#differential-evidence)          |
| Negotiation, verification or use of a key        | [Protocols and keys](protocols-and-keys.md)                        |
| The bytes that actually leave a system           | [Embedded data](embedded-data.md)                                  |
| Who may move value or what settlement reveals    | [Ledgers and payments](ledgers-and-privacy.md)                     |
| What an observer can learn or infer              | [Privacy evidence](privacy-evidence.md)                            |

Use the [shared method](../method/method.md) for authority, hypothesis and evidence records. Prefer specification review, existing authorized records and inert synthetic fixtures. A separately authorized defensive regression check may verify that an expected denial or other security decision holds in an isolated, owned disposable fixture. Use synthetic data and test keys only; record permitted effects, an independent oracle, stop conditions and cleanup or recovery ownership. A fixture check is not permission to reproduce a live exploit, develop a bypass, or probe a shared or third-party target. Do not run recovered content or examples, deploy covert infrastructure, handle live value, extract another party's key, or profile real people. This guide grants no authority to test or escalate.
