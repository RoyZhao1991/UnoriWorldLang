# Contributing to UnoriWorldLang

Code contributions are submitted under the [Apache License, Version 2.0](LICENSE).
Read the [notice](NOTICE) and [brand policy](TRADEMARKS.md). Include origin,
license, modification history and applicable notices for third-party inputs.
Keep dependencies and artwork distinguishable from original code. Do not
submit confidential data, private weights, or material you cannot license.

## Rendering and validation

Define each physical rule once. Keep creative choices in WorldLang.
Share the implementation between backends and let the compiler select
specializations from semantic facts, dependencies, hardware and runtime
state. Each specialization needs a general fallback, a differential test
and an independent physical reference where applicable. Preserve quality
and performance. See the [rendering validation record](docs/ARCHITECTURE.zh-CN.md).

Use numerical traces and frame digests by default. If a validation run
needs video, record the temporary filenames for that run. Once recording
and all checks have finished, save the conclusions, reproduction inputs
and small supporting records. Then remove those temporary recordings,
transcodes and segments. Exclude files in use, creative source assets,
requested deliverables and any capture owned by another active run.

## Additional permission for embeddable code

[WorldLang Compiled Output Exception 1.0](LICENSE-EXCEPTION) is a proposal
pending legal review. It has no current effect. For code eligible to be
embedded, maintainers must record an affirmative grant from each relevant
rightsholder covering the exact approved text before designating that code
as covered. No silence, commit attribution or past Apache contribution
is treated as consent. An employer's authorization may also be needed.

Use the following confirmation in a signed commit or pull request when the
final text and its revision are available. Identify any exclusions by path.

> I have authority to submit this contribution under Apache-2.0. For my
> applicable original code I also grant the additional permissions in the
> WorldLang Compiled Output Exception [version and file digest], effective
> upon its adoption, to all recipients of the covered code. I have identified
> all third-party material and any parts outside that authorization.

A Signed-off-by line alone does not grant this additional permission.
If a grant is missing, keep the affected code under its existing terms
and preserve its notices. Keep it outside the exception, obtain consent
or replace it before relying on that permission. Record changes to the
terms separately. A new version requires review of the relevant grants.
