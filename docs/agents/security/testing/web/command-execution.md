# Command, Argument and Executable Selection

Apply the mandatory [shared method](../method/method.md). The local experiment and PoC fields below are domain-specific additions, not substitutes for its authorization, environment, reporting-state and retention requirements.

## Applies when

Use this page when caller-controlled data may choose an executable, enter a shell or interpreter, become an argument or option, influence a script/rule engine, or survive into a later privileged consumer.

## Distinguish the execution boundary

Treat these as separate hypotheses:

- **Shell structure:** input changes the shell grammar rather than remaining one argument.
- **Argument or option structure:** no shell is present, but an attacker-controlled value becomes a flag, response-file entry, line-delimited option, or configuration directive interpreted by the child program.
- **Executable selection:** a path, connector, provider, handler, or plugin name escapes the intended executable set.
- **Language evaluation:** route rule, expression and template assessment to [template and expression authority](template-and-expression.md). This page owns shell/argument structure, executable selection and any subsequent process launch; evaluator behavior alone does not prove that launch.
- **Second-order execution:** input is stored as data, then a later job, log parser, certificate processor, report generator, or maintenance task places it into an execution boundary.

Proving one does not prove the others. Record the exact API and representation at the boundary: command string, executable plus argument vector, environment, standard input protocol, configuration file, expression, or selected path.

## Falsifiable experiment

**Property.** Untrusted data cannot alter the executable, operation, or argument structure beyond the application’s intended values.

**Null hypothesis.** A synthetic value remains one inert data item and causes only the documented operation.

**Violation hypothesis.** Changing only a structural feature of the value causes a second benign operation, selects an unintended executable or option, or changes the child program’s interpreted structure.

**Benign alternatives.** Input validation, application-level branching, a pre-existing delayed job, ordinary timeout, or the selected utility’s documented handling of an invalid value can change output without execution control.

**Measurement failures.** A proxy or form encoder may rewrite the input; a wrapper may invoke a different API than source inspection suggests; a callback may arrive from another case; a fixture file may pre-exist; or a later consumer may not have run.

Establish a valid baseline first. Change one representation feature while preserving the business value when possible. Observe the process-launch boundary (or the separately routed evaluator) in an owned build, then verify a uniquely named fixture-local effect. For a second-order path, correlate the writer, stored bytes, later reader, emitted process or interpreter input, and effect chronology.

## Safe capability ladder

1. Trace a unique marker to the execution-boundary input.
2. Show that the parser treats a boundary character, line, option prefix, path component, or expression token as structure in an instrumented fixture.
3. Produce one harmless effect in a disposable environment, such as writing a random marker to a fixture-owned temporary directory or invoking a test double that records its arguments.
4. Identify the effective process identity and containment from host evidence.
5. Bound impact from that authority without reading real secrets, opening an external shell, downloading code, persisting state, or reaching a third-party destination.

Marker arrival alone is reachability, not command execution. A delay alone is not execution unless matched controls and an execution trace exclude load, rate limiting, locking, and network variance.

## Production-safe PoC

Retain:

- the minimized input and its decoded representation at every relevant layer;
- the selected executable/interpreter and exact argument or expression structure;
- process, audit, test-double, or instrumented trace showing the boundary was crossed;
- fixture-local pre/post state and harmless effect;
- the principal and confinement under which it ran;
- valid and benign-control cases;
- cleanup and confirmation that no child process, scheduled work, or output file remains.

Do not use a reverse shell, credential read, external download, service disruption, real user data, or persistence to prove the finding. If the exact deployed execution boundary cannot be observed safely, report source or fixture evidence separately from deployment qualification.

## Claim boundaries

- Unsafe string construction plus caller influence supports a source-level execution-risk finding; it does not establish deployed reachability.
- Observed structure change supports parser or argument control; it does not establish operating-system command execution when the child is a test double.
- Harmless execution in a matching disposable build supports execution for that build and configuration; it does not establish production authority or blast radius.
- A privileged effective identity supports a capability concern only for resources independently shown reachable under that identity.

Route remediation to [injection prevention](../../coding/injection.md), [file handling](../../coding/file-handling.md), or [untrusted execution](../../coding/untrusted-execution.md) after the assessment claim is complete.
