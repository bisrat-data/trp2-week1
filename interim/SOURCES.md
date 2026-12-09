# Sources for each mechanism

Each incident rests on a behaviour that is documented. Where a behaviour is a simplification in the world, that is said.
Nothing here was observed in my own runs yet: my Pi + router runs start after the Interim. (Update this once Monday/Tuesday runs exist.)

## Incident 1: Cache hit 0% (`cache-hit-zero`)
Mechanism: the usage reader fills a default (0) for a field that was renamed in a newer usage schema.
- **Prompt caching prices A** documents the cache fields a provider reports: `cache_read_input_tokens`, `cache_creation_input_tokens` and `input_tokens` inside `usage`.
- **Prompt caching prices B** reports cached tokens under a different name: `cached_tokens` inside `usage.input_tokens_details` (and `cache_write_tokens`).
- Why it is plausible: two providers name the same quantity differently, so a gateway that normalises them can rename a field in a release. A reader still on the older schema then sees the field as missing.
- Simplification: in the world the gateway emits one usage event per call; real gateways may batch.

## Incident 2: The floor that did not hold (`floor-that-did-not-hold`)
Mechanism: a policy gate is bypassed because calls carry the wrong source label (caused inside the plugin, by its task labeller).
- **Week 1 brief**: the routing policy has floors (payments and auth work always on the strong model) applied after the engine's advice.
- **Pi extensions**: the plugin acts through Pi's `model_select` event and the `before_provider_request` hook, "fired after the provider-specific payload is built, right before the request is sent". The floor depends on the plugin labelling each request correctly before that point.
- Simplification: the labeller is modelled as a separate worker; in a real plugin it is a function inside the extension.

## Incident 3: Estimates that drift (`stale-price-sheet`)
Mechanism: the switch-cost estimate uses a cached price sheet that stopped refreshing.
- **Prompt caching prices A**: a 5-minute cache write costs 1.25x the base input price, a 1-hour write 2x, a cache read 0.1x (0.05x on some models, 0.025x on others). The default lifetime is 5 minutes, refreshed for free each time it is used. A switch-cost estimate needs these numbers to be current.
- **Prompt caching prices B**: caching is on by default for supported models, the default lifetime is 30 minutes, and cache reads are 0.1x or 0.05x of the input rate depending on the model. Different providers mean different numbers in the price sheet.
- Decoy (compaction): **Pi extensions** documents compaction events (`session_before_compact`, `session_compact`), so a compaction really can reset a prompt cache. In this incident it happened, but the evidence clears it.

## References (opened 9 December 2026)
- **Prompt caching prices A**: Anthropic, Prompt caching. https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- **Prompt caching prices B**: OpenAI, Prompt caching. https://developers.openai.com/api/docs/guides/prompt-caching
- **Pi extensions**: Pi, Extensions. https://docs.pi.dev/latest/extensions
- **Week 1 brief**: TRP2 Week 1, The Routed Harness (10 Academy).
