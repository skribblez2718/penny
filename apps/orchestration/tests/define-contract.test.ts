import { SkillSchemaValidationError } from "../dist/skill-contracts/common.js";
import { describe, expect, it } from "vitest";

import {
  SpecificationDraftValidationError,
  DefinitionProtectedContentUnrepresentableError,
  assertDefinitionProtectedContentRepresentable,
  validateProtectedDefinitionDraft,
  parseSpecificationDraft,
  parseSpecificationDraftCandidate,
  SpecificationDraftFooterSchema,
  validateContract,
  persistedSpecificationDraft as serializeSpecificationDraft,
  checkDefinitionSupportLocator,
  canonicalizeDefinitionFrame,
  validateDefinitionFrame,
  validateDefinitionClarificationChallenge,
  mapDefinitionGateResponse,
  stableDefinitionId,
  DEFINE_START_ADMISSION,
  SpecificationLineageSchema,
  assertSpecificationLineage,
  canonicalJson,
  canonicalizeDefinitionRequest,
  definitionRequestConstraints,
  definitionRequestSha256,
  definitionRequestSourceItems,
  definitionSourceManifest,
  validateDefinitionSourceManifest,
  sealSpecification,
  sha256,
  specificationDraftPromptContract,
  specificationLineagePromptContract,
  specificationProfile,
  validateCanonicalSpecificationBytes,
  validateDefinitionRequest,
  validateSpecification,
  validateSpecificationDraft,
  type ArtifactRef,
  type SpecificationDraft,
} from "../dist/index.js";
import {
  DEFINE_DRAFT_ARTIFACT_ID,
  DEFINE_REQUEST_ARTIFACT_ID,
  genericDefinitionRequest,
  genericSpecificationCore,
  genericSpecificationFixture,
  fortySixSourceFixture,
  keyedSpecificationDraft,
  definitionFrameFixture,
  genericDefinitionFrame,
  type IndexedSpecificationFixtureDraft,
} from "./fixtures/define-fixtures.js";

import { markdownFixtures } from "./fixtures/render-markdown-fixtures.js";

function validateIndexedDraft(
  draft: IndexedSpecificationFixtureDraft,
  input: Parameters<typeof validateSpecificationDraft>[1]
) {
  return validateSpecificationDraft(keyedSpecificationDraft(draft, input.request), input);
}

describe("DefinitionRequest, DefinitionFrame, and Specification", () => {
  it("carries presentation-only requirement titles and topics without changing stable IDs", () => {
    const fixture = genericSpecificationFixture();
    const seal = (draft: SpecificationDraft) =>
      sealSpecification({
        request: fixture.request,
        frame: fixture.frame,
        draft,
        draftBytes: serializeSpecificationDraft(draft),
        requestSha256: definitionRequestSha256(fixture.request),
        sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
        sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
        exactInputArtifactIds: [],
      });
    const titled = (title: string, topic = "Transition readiness"): SpecificationDraft => ({
      ...fixture.keyedDraft,
      specification: {
        ...fixture.keyedDraft.specification,
        requirements: fixture.keyedDraft.specification.requirements.map((entry, index) => ({
          ...entry,
          title: `${title} ${index + 1}`,
          topic,
        })),
      },
    });
    const sealed = seal(titled("Readiness check"));
    expect(sealed.requirements.map((entry) => entry.item_id)).toEqual(
      fixture.specification.requirements.map((entry) => entry.item_id)
    );
    // Canonical order is by stable ID, so check every row rather than a position.
    for (const entry of sealed.requirements) {
      expect(entry.title).toMatch(/^Readiness check \d+$/u);
      expect(entry.topic).toBe("Transition readiness");
    }
    expect(validateSpecification(sealed)).toEqual(sealed);
    expect(() => seal(titled("Two\nlines"))).toThrow(/requirement title failed validation/u);
    expect(() => seal(titled("x".repeat(97)))).toThrow(/requirements\/0\/title/u);
    expect(() => seal(titled("Fine", " "))).toThrow(/requirement topic failed validation/u);
  });

  it("R04 keeps new item IDs across revisions and requires explicit decision/reference supersession", () => {
    const fixture = markdownFixtures();
    const prior = fixture.specification;
    const priorId = `art_${sha256(canonicalJson(prior))}`;
    const request = canonicalizeDefinitionRequest({
      goal: fixture.request.goal,
      constraints: { ...definitionRequestConstraints(fixture.request), mode: "revise" },
      exactInputArtifactIds: [priorId],
    });
    const frame = genericDefinitionFrame(request);
    const imported = definitionRequestSourceItems(request).find(
      (entry) => entry.kind === "input_artifact"
    );
    if (imported === undefined) throw new Error("missing imported source");
    const base = fixture.keyed.specification;
    const originalDecision = base.design_decisions[0];
    const originalRef = base.references[0];
    const priorDecision = prior.design_decisions?.[0];
    const priorRef = prior.references?.[0];
    if (
      originalDecision === undefined ||
      originalRef === undefined ||
      priorDecision === undefined ||
      priorRef === undefined
    )
      throw new Error("missing new rows");
    const core = {
      ...base,
      objectives: base.objectives.map((entry, index) =>
        index === 0
          ? { ...entry, source_item_indexes: [...entry.source_item_indexes, imported.ordinal] }
          : entry
      ),
      source_coverage: [
        ...base.source_coverage,
        {
          source_item_index: imported.ordinal,
          disposition: "incorporated" as const,
          rationale: "Preserve the exact prior product.",
        },
      ],
    };
    const seal = (draft: SpecificationDraft) =>
      sealSpecification({
        request,
        frame,
        draft,
        draftBytes: serializeSpecificationDraft(draft),
        requestSha256: definitionRequestSha256(request),
        sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
        sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
        exactInputArtifactIds: [priorId],
        priorSpecification: prior,
        priorSpecificationArtifactId: priorId,
      });
    const unchanged = seal({ ...fixture.keyed, specification: core });
    expect(unchanged.design_decisions).toEqual(prior.design_decisions);
    expect(unchanged.references).toEqual(prior.references);
    const changed = {
      ...fixture.keyed,
      specification: {
        ...core,
        references: [{ ...originalRef, locator: "Revised guide section 3" }],
        design_decisions: [{ ...originalDecision, basis: "Updated provisional rationale." }],
      },
    };
    expect(() => seal(changed)).toThrow(/silently drops prior item/u);
    const revised = seal({
      ...changed,
      specification: {
        ...changed.specification,
        supersession_intents: [
          {
            prior_item_id: priorRef.item_id,
            replacement: { kind: "reference", draft_key: originalRef.draft_key },
            reason: "Update the qualified reference point.",
          },
          {
            prior_item_id: priorDecision.item_id,
            replacement: { kind: "design_decision", draft_key: originalDecision.draft_key },
            reason: "Update the rationale and reference link.",
          },
        ],
      },
    });
    expect(revised.supersession).toHaveLength(2);
    expect(
      validateCanonicalSpecificationBytes(Buffer.from(canonicalJson(revised)), undefined, {
        priorSpecification: prior,
      })
    ).toEqual(revised);
    expect(() =>
      seal({
        ...changed,
        specification: {
          ...changed.specification,
          supersession_intents: [
            {
              prior_item_id: priorRef.item_id,
              replacement: { kind: "reference", draft_key: "missing" },
              reason: "Unknown key.",
            },
          ],
        },
      })
    ).toThrow(/unknown reference key/u);
  });

  it("R04 seals all supported decision statuses with attributed references and stable roundtrip", () => {
    const fixture = genericSpecificationFixture();
    const source = definitionRequestSourceItems(fixture.request).find(
      (entry) => entry.kind === "in_scope"
    );
    if (source === undefined) throw new Error("missing selection source");
    for (const decision_status of ["proposed", "caller_selected", "open"] as const) {
      for (const evidence_status of ["none", "source_reported"] as const) {
        const draft = {
          ...fixture.keyedDraft,
          specification: {
            ...fixture.keyedDraft.specification,
            references: [
              {
                draft_key: "ref",
                label: "Request scope",
                locator: "Request included scope",
                source_item_indexes: [source.ordinal],
              },
            ],
            design_decisions: [
              {
                draft_key: "decision",
                statement: fixture.request.in_scope[0] ?? "missing",
                decision_status,
                evidence_status,
                basis: "Scope selects the boundary when marked caller_selected.",
                change_trigger: "Caller changes scope.",
                reference_keys: ["ref"],
                requirement_keys: ["req-1"],
                ...(decision_status === "caller_selected"
                  ? { source_item_indexes: [source.ordinal] }
                  : {}),
              },
            ],
          },
        };
        const bytes = serializeSpecificationDraft(draft);
        const sealed = sealSpecification({
          request: fixture.request,
          frame: fixture.frame,
          draft,
          draftBytes: bytes,
          requestSha256: definitionRequestSha256(fixture.request),
          sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
          sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
          exactInputArtifactIds: [],
        });
        expect(validateCanonicalSpecificationBytes(Buffer.from(canonicalJson(sealed)))).toEqual(
          sealed
        );
        expect(sealed.design_decisions?.[0]).toMatchObject({
          decision_status,
          evidence_status,
          reference_ids: [sealed.references?.[0]?.item_id],
        });
        const changedKey = {
          ...draft,
          specification: {
            ...draft.specification,
            design_decisions: draft.specification.design_decisions.map((entry) => ({
              ...entry,
              draft_key: "renamed",
            })),
          },
        };
        const second = sealSpecification({
          request: fixture.request,
          frame: fixture.frame,
          draft: changedKey,
          draftBytes: serializeSpecificationDraft(changedKey),
          requestSha256: definitionRequestSha256(fixture.request),
          sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
          sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
          exactInputArtifactIds: [],
        });
        expect(second.design_decisions).toEqual(sealed.design_decisions);
        expect(second.references).toEqual(sealed.references);
      }
    }
  });

  it("R04 refuses admitted evidence, unselected caller decisions, unattributed reporting and dangling links with typed diagnostics", () => {
    const fixture = genericSpecificationFixture();
    const base = {
      draft_key: "decision",
      statement: "Candidate choice.",
      decision_status: "proposed" as const,
      evidence_status: "none" as const,
      basis: "A candidate only.",
      change_trigger: "New information.",
      reference_keys: [],
      requirement_keys: [],
    };
    for (const [patch, code] of [
      [{ evidence_status: "admitted_evidence" }, "UNSUPPORTED_DECISION_EVIDENCE_STATUS"],
      [{ decision_status: "caller_selected" }, "CALLER_SELECTION_SOURCE_REQUIRED"],
      [
        { decision_status: "caller_selected", source_item_indexes: [0] },
        "CALLER_SELECTION_SOURCE_REQUIRED",
      ],
      [{ evidence_status: "source_reported" }, "ATTRIBUTED_REFERENCE_REQUIRED"],
      [{ reference_keys: ["missing"] }, "UNKNOWN_REFERENCE_KEY"],
      [{ requirement_keys: ["missing"] }, "UNKNOWN_REQUIREMENT_KEY"],
    ] as const) {
      const draft = {
        ...fixture.keyedDraft,
        specification: {
          ...fixture.keyedDraft.specification,
          design_decisions: [{ ...base, ...patch }],
        },
      };
      try {
        validateSpecificationDraft(draft, fixture);
        throw new Error("unexpected acceptance");
      } catch (error) {
        expect(error).toBeInstanceOf(SpecificationDraftValidationError);
        if (!(error instanceof SpecificationDraftValidationError)) throw error;
        expect(error.sealIssues.map((entry) => entry.code)).toContain(code);
      }
    }
  });

  it.each([
    ["missing", undefined, "SCHEMA_INVALID"],
    ["empty", [], "SCHEMA_INVALID"],
    ["out of range", [127], "SEMANTIC_INVALID"],
  ] as const)(
    "R04 refuses %s reference attribution before sealing",
    (_name, indexes, failureClass) => {
      const fixture = genericSpecificationFixture();
      const draft = {
        ...fixture.keyedDraft,
        specification: {
          ...fixture.keyedDraft.specification,
          references: [
            {
              draft_key: "reference",
              label: "Request scope",
              locator: "Request in_scope",
              ...(indexes === undefined ? {} : { source_item_indexes: [...indexes] }),
            },
          ],
        },
      };
      for (const check of [
        () => validateSpecificationDraft(draft, fixture),
        () =>
          sealSpecification({
            ...fixture,
            draft: validateSpecificationDraft(draft, fixture),
            draftBytes: Buffer.from(canonicalJson(draft)),
            requestSha256: definitionRequestSha256(fixture.request),
            sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
            sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
            exactInputArtifactIds: [],
          }),
      ]) {
        try {
          check();
          throw new Error("unexpected acceptance");
        } catch (error) {
          expect(error).toBeInstanceOf(SpecificationDraftValidationError);
          if (!(error instanceof SpecificationDraftValidationError)) throw error;
          expect(error.failureClass).toBe(failureClass);
          if (indexes?.length)
            expect(error.sealIssues.map((issue) => issue.code)).toContain(
              "OUT_OF_RANGE_SOURCE_ORDINAL"
            );
        }
      }
    }
  );

  it("R04 directly refuses canonical references without nonempty valid non-conduct links", () => {
    const { specification } = markdownFixtures();
    const reference = specification.references?.[0];
    if (reference === undefined) throw new Error("missing reference");
    const conduct = specification.source_items.find((source) => source.kind === "run_constraint");
    if (conduct === undefined) throw new Error("missing conduct source");
    const { source_item_ids, ...missing } = reference;
    expect(source_item_ids.length).toBeGreaterThan(0);
    for (const row of [
      missing,
      { ...reference, source_item_ids: [] },
      { ...reference, source_item_ids: ["unknown-source"] },
      { ...reference, source_item_ids: [conduct.source_item_id] },
    ]) {
      const invalid = { ...specification, references: [row] };
      expect(() => validateSpecification(invalid)).toThrow();
      expect(() =>
        validateCanonicalSpecificationBytes(Buffer.from(canonicalJson(invalid)))
      ).toThrow();
    }
  });

  it("R04 source_reported roundtrip retains the guide revision actually reported by the request", () => {
    const { request, specification } = markdownFixtures();
    expect(request.goal).toContain(
      "guide revision 4 section 2 as a candidate review starting point, not independently verified"
    );
    const reference = specification.references?.[0];
    const decision = specification.design_decisions?.[0];
    if (reference === undefined || decision === undefined)
      throw new Error("missing reported fixture");
    expect(reference.locator).toBe("guide revision 4 section 2");
    expect(reference.source_item_ids).toEqual([
      definitionRequestSourceItems(request)[0]?.source_item_id,
    ]);
    expect(decision.evidence_status).toBe("source_reported");
    expect(decision.reference_ids).toEqual([reference.item_id]);
    expect(validateCanonicalSpecificationBytes(Buffer.from(canonicalJson(specification)))).toEqual(
      specification
    );
  });

  it("R04/R01 forbids conduct source links on decisions and references", () => {
    const fixture = genericSpecificationFixture();
    const request = canonicalizeDefinitionRequest({
      goal: fixture.request.goal,
      constraints: {
        ...definitionRequestConstraints(fixture.request),
        run_constraints: ["Use supplied inputs only."],
      },
      exactInputArtifactIds: [],
    });
    const source = definitionRequestSourceItems(request).find(
      (entry) => entry.kind === "run_constraint"
    );
    if (source === undefined) throw new Error("missing conduct source");
    for (const rows of [
      {
        references: [
          {
            draft_key: "ref",
            label: "Run rule",
            locator: "Run constraints",
            source_item_indexes: [source.ordinal],
          },
        ],
      },
      {
        design_decisions: [
          {
            draft_key: "decision",
            statement: "Run rule",
            decision_status: "proposed",
            evidence_status: "none",
            basis: "No product meaning.",
            change_trigger: "Run ends.",
            reference_keys: [],
            requirement_keys: [],
            source_item_indexes: [source.ordinal],
          },
        ],
      },
    ]) {
      const draft = {
        ...fixture.keyedDraft,
        specification: {
          ...fixture.keyedDraft.specification,
          ...rows,
          source_coverage: definitionRequestSourceItems(request).map((entry) => ({
            source_item_index: entry.ordinal,
            disposition: entry.kind === "run_constraint" ? "conduct_only" : "incorporated",
            rationale: "Preserve source meaning.",
          })),
        },
      };
      try {
        validateSpecificationDraft(draft, { request, frame: genericDefinitionFrame(request) });
        throw new Error("unexpected acceptance");
      } catch (error) {
        expect(error).toBeInstanceOf(SpecificationDraftValidationError);
        if (!(error instanceof SpecificationDraftValidationError)) throw error;
        expect(error.sealIssues.map((entry) => entry.code)).toContain("CONDUCT_SOURCE_LINKED");
      }
    }
  });

  it("R11 considers required categories using requirement XOR substantive not-applicable rationale", () => {
    const fixture = genericSpecificationFixture();
    const software = specificationProfile("software");
    const request = canonicalizeDefinitionRequest({
      goal: fixture.request.goal,
      constraints: {
        ...definitionRequestConstraints(fixture.request),
        requested_profile_id: "software",
      },
      exactInputArtifactIds: [],
    });
    const frame = definitionFrameFixture({
      request,
      selectedProfileId: "software",
      profileSelectionBasis: "Caller selected software.",
      route: "author",
      routeReason: "Scope is sufficient.",
    }).frame;
    const core = {
      ...fixture.keyedDraft.specification,
      profile: frame.profile,
      category_applicability: software.required_requirement_categories
        .filter(
          (category) =>
            !fixture.keyedDraft.specification.requirements.some(
              (entry) => entry.category === category
            )
        )
        .map((category) => ({
          category,
          status: "not_applicable" as const,
          rationale: "No such product surface is included in this bounded fixture.",
        })),
      standards_status: software.required_standard_categories.map((category, index) => ({
        draft_key: `standard-${index}`,
        category,
        standard: "No applicable external standard.",
        status: "not_applicable" as const,
        rationale: "No external certification is claimed.",
        evidence_artifact_slots: [],
        source_item_indexes: [0],
      })),
    };
    const draft = { ...fixture.keyedDraft, specification: core };
    const sealed = sealSpecification({
      request,
      frame,
      draft,
      draftBytes: serializeSpecificationDraft(draft),
      requestSha256: definitionRequestSha256(request),
      sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
      sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
      exactInputArtifactIds: [],
    });
    expect(sealed.category_applicability.some((entry) => entry.category === "accessibility")).toBe(
      true
    );
    expect(validateSpecification(sealed)).toEqual(sealed);
    const category = core.requirements[0]?.category;
    if (category === undefined) throw new Error("missing category");
    for (const category_applicability of [
      core.category_applicability.map((entry) => ({ ...entry, rationale: " " })),
      [
        ...core.category_applicability,
        { category, status: "not_applicable" as const, rationale: "Conflicting exclusion." },
      ],
      core.category_applicability.filter((entry) => entry.category !== "accessibility"),
    ]) {
      expect(() =>
        validateSpecificationDraft(
          { ...draft, specification: { ...core, category_applicability } },
          { request, frame }
        )
      ).toThrow(SpecificationDraftValidationError);
      expect(() => validateSpecification({ ...sealed, category_applicability })).toThrow();
    }
    const { category_applicability: omitted, ...missing } = core;
    expect(omitted.length).toBeGreaterThan(0);
    expect(() =>
      validateSpecificationDraft({ ...draft, specification: missing }, { request, frame })
    ).toThrow(SpecificationDraftValidationError);
  });

  it("R07/R19 refuses missing or invalid handoff with typed schema errors", () => {
    const { specification, request } = genericSpecificationFixture();
    const { handoff, ...missing } = specification;
    expect(handoff).toEqual(request.handoff);
    expect(() => validateSpecification(missing)).toThrow(SkillSchemaValidationError);
    for (const invalid of [
      undefined,
      { ...handoff, fitness_target: "unknown" },
      { ...handoff, consumer: " " },
    ]) {
      expect(() =>
        canonicalizeDefinitionRequest({
          goal: request.goal,
          constraints: { ...definitionRequestConstraints(request), handoff: invalid },
          exactInputArtifactIds: [],
        })
      ).toThrow(SkillSchemaValidationError);
    }
    expect(() =>
      validateSpecification({
        ...specification,
        handoff: { ...handoff, consumer: "Changed consumer" },
      })
    ).toThrow(SkillSchemaValidationError);
  });

  it("R01 seals conduct-only sources without any product links and rejects all other dispositions", () => {
    const base = genericDefinitionRequest();
    const request = canonicalizeDefinitionRequest({
      goal: base.goal,
      constraints: {
        ...definitionRequestConstraints(base),
        run_constraints: ["Use only the assigned evidence during this run."],
      },
      exactInputArtifactIds: [],
    });
    const frame = genericDefinitionFrame(request);
    const sources = definitionRequestSourceItems(request);
    const ordinal = sources.find((source) => source.kind === "run_constraint")?.ordinal;
    if (ordinal === undefined) throw new Error("missing conduct ordinal");
    const draft = keyedSpecificationDraft(
      {
        ...genericSpecificationFixture().draft,
        source_coverage: [
          ...genericSpecificationCore(frame).source_coverage,
          {
            source_item_index: ordinal,
            disposition: "conduct_only",
            rationale: "Binding run conduct, not product content.",
          },
        ],
      },
      request
    );
    const product = sealSpecification({
      request,
      frame,
      draft,
      draftBytes: serializeSpecificationDraft(draft),
      requestSha256: definitionRequestSha256(request),
      sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
      sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
      exactInputArtifactIds: [],
    });
    expect(product.handoff).toEqual(request.handoff);
    expect(product.source_coverage.find((row) => row.disposition === "conduct_only")).toMatchObject(
      { product_item_ids: [] }
    );
    for (const disposition of ["incorporated", "excluded", "unresolved"] as const) {
      expect(() =>
        validateSpecificationDraft(
          {
            ...draft,
            specification: {
              ...draft.specification,
              source_coverage: draft.specification.source_coverage.map((row) =>
                row.source_item_index === ordinal ? { ...row, disposition } : row
              ),
            },
          },
          { request, frame }
        )
      ).toThrow(SpecificationDraftValidationError);
    }
    expect(() =>
      validateSpecificationDraft(
        {
          ...draft,
          specification: {
            ...draft.specification,
            source_coverage: draft.specification.source_coverage.map((row) =>
              row.source_item_index === 0 ? { ...row, disposition: "conduct_only" } : row
            ),
          },
        },
        { request, frame }
      )
    ).toThrow(SpecificationDraftValidationError);
    // Every semantic collection is prohibited, not only requirements and constraints.
    for (const collection of [
      "objectives",
      "requirements",
      "acceptance_criteria",
      "constraints",
      "non_goals",
      "assumptions",
      "risks",
      "open_questions",
      "standards_status",
    ] as const) {
      const core = structuredClone(draft.specification);
      switch (collection) {
        case "assumptions":
          core.assumptions.push({
            draft_key: "conduct-assumption",
            statement: "Conduct assumption",
            source_item_indexes: [ordinal],
          });
          break;
        case "risks":
          core.risks.push({
            draft_key: "conduct-risk",
            statement: "Conduct risk",
            impact: "Run impact",
            mitigation: "Run mitigation",
            source_item_indexes: [ordinal],
          });
          break;
        case "open_questions":
          core.open_questions.push({
            draft_key: "conduct-question",
            question: "Run question?",
            owner: "caller",
            blocking: false,
            source_item_indexes: [ordinal],
          });
          break;
        case "standards_status":
          core.standards_status.push({
            draft_key: "conduct-standard",
            category: "conduct",
            standard: "Run standard",
            status: "not_assessed",
            rationale: "Run rule",
            evidence_artifact_slots: [],
            source_item_indexes: [ordinal],
          });
          break;
        default: {
          const item = core[collection][0];
          if (item === undefined) throw new Error(`missing fixture collection ${collection}`);
          item.source_item_indexes.push(ordinal);
        }
      }
      try {
        validateSpecificationDraft({ ...draft, specification: core }, { request, frame });
        throw new Error(`expected conduct refusal for ${collection}`);
      } catch (error) {
        expect(error).toBeInstanceOf(SpecificationDraftValidationError);
        if (!(error instanceof SpecificationDraftValidationError)) throw error;
        expect(error.sealIssues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ code: "CONDUCT_SOURCE_LINKED", source_ordinals: [ordinal] }),
          ])
        );
      }
    }
  });

  it.each(["hard_constraint", "prior_decision"] as const)(
    "AC02 seals suspected run-only %s verbatim with a nonblocking misclassification question",
    (kind) => {
      const base = genericDefinitionRequest();
      const protectedText = "For this run only, use the supplied evidence.";
      const request = canonicalizeDefinitionRequest({
        goal: base.goal,
        constraints: {
          ...definitionRequestConstraints(base),
          ...(kind === "hard_constraint"
            ? { hard_constraints: [protectedText] }
            : { prior_decisions: [{ statement: "Evidence rule", binding_effect: protectedText }] }),
        },
        exactInputArtifactIds: [],
      });
      const frame = genericDefinitionFrame(request);
      const ordinal = definitionRequestSourceItems(request).find(
        (source) => source.kind === kind
      )?.ordinal;
      if (ordinal === undefined) throw new Error("missing protected source ordinal");
      const core = structuredClone(genericSpecificationFixture().draft);
      if (kind === "hard_constraint") {
        const constraint = core.constraints[0];
        if (constraint === undefined) throw new Error("missing fixture constraint");
        constraint.statement = protectedText;
      } else core.constraints.push({ statement: protectedText, source_item_indexes: [ordinal] });
      core.open_questions.push({
        question:
          "Was the protected evidence rule misclassified as a product obligation rather than run-only conduct?",
        owner: "caller",
        blocking: false,
        source_item_indexes: [ordinal],
      });
      if (kind === "prior_decision")
        core.source_coverage.push({
          source_item_index: ordinal,
          disposition: "incorporated",
          rationale: "Preserved verbatim pending a nonblocking misclassification question.",
        });
      const draft = keyedSpecificationDraft(core, request);
      const product = sealSpecification({
        request,
        frame,
        draft,
        draftBytes: serializeSpecificationDraft(draft),
        requestSha256: definitionRequestSha256(request),
        sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
        sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
        exactInputArtifactIds: [],
      });
      expect(product.disposition).toBe("ready");
      expect(product.constraints).toEqual(
        expect.arrayContaining([expect.objectContaining({ statement: protectedText })])
      );
      expect(product.open_questions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            question: core.open_questions[0]?.question,
            owner: "caller",
            blocking: false,
          }),
        ])
      );
      expect(() => validateSpecification(product)).not.toThrow();
    }
  );

  it.each(["requirements", "constraints", "non_goals"] as const)(
    "R03 preserves a binding effect verbatim in %s with its source link",
    (collection) => {
      const base = genericDefinitionRequest();
      const effect = "Retain the existing interface.";
      const request = canonicalizeDefinitionRequest({
        goal: base.goal,
        constraints: {
          ...definitionRequestConstraints(base),
          prior_decisions: [{ statement: "Keep the interface.", binding_effect: effect }],
        },
        exactInputArtifactIds: [],
      });
      const frame = genericDefinitionFrame(request);
      const ordinal = definitionRequestSourceItems(request).find(
        (source) => source.kind === "prior_decision"
      )?.ordinal;
      if (ordinal === undefined) throw new Error("missing decision ordinal");
      const core = structuredClone(genericSpecificationFixture().draft);
      const row = { statement: effect, source_item_indexes: [ordinal] };
      if (collection === "requirements") {
        core.requirements.push({
          ...row,
          category: "constraint",
          priority: "must",
          objective_indexes: [0],
        });
        core.acceptance_criteria.push({
          statement: "The interface is retained.",
          observation: "Inspect the interface contract.",
          requirement_indexes: [core.requirements.length - 1],
          source_item_indexes: [ordinal],
        });
      } else core[collection].push(row);
      core.source_coverage.push({
        source_item_index: ordinal,
        disposition: "incorporated",
        rationale: "Preserve the prior decision.",
      });
      const draft = keyedSpecificationDraft(core, request);
      expect(() => validateSpecificationDraft(draft, { request, frame })).not.toThrow();
      const product = sealSpecification({
        request,
        frame,
        draft,
        draftBytes: serializeSpecificationDraft(draft),
        requestSha256: definitionRequestSha256(request),
        sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
        sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
        exactInputArtifactIds: [],
      });
      expect(product[collection]).toEqual(
        expect.arrayContaining([expect.objectContaining({ statement: effect })])
      );
      for (const defect of ["paraphrase", "missing link"] as const) {
        const invalid = structuredClone(draft);
        const item = invalid.specification[collection].find((item) => item.statement === effect);
        if (item === undefined) throw new Error("missing binding item");
        if (defect === "paraphrase") item.statement = "Keep the interface similar.";
        else item.source_item_indexes = [0];
        expect(() => validateSpecificationDraft(invalid, { request, frame })).toThrow(
          SpecificationDraftValidationError
        );
      }
    }
  );

  it("refuses impossible protected text before a Define start can materialize artifacts", () => {
    const base = genericDefinitionRequest();
    const make = (out: string[], non: string[] = []) =>
      canonicalizeDefinitionRequest({
        goal: base.goal,
        constraints: { ...definitionRequestConstraints(base), out_of_scope: out, non_goals: non },
        exactInputArtifactIds: [],
      });
    expect(() =>
      assertDefinitionProtectedContentRepresentable(make(["é".repeat(1024)]))
    ).not.toThrow();
    for (const bytes of [2049, 4096]) {
      expect(() =>
        assertDefinitionProtectedContentRepresentable(make(["x".repeat(bytes)]))
      ).toThrow("DEFINITION_PROTECTED_CONTENT_UNREPRESENTABLE");
    }
    const tooLong = make(["é".repeat(1025)]);
    try {
      assertDefinitionProtectedContentRepresentable(tooLong);
      throw new Error("expected refusal");
    } catch (error) {
      expect(error).toBeInstanceOf(DefinitionProtectedContentUnrepresentableError);
      expect(error).toMatchObject({
        code: "DEFINITION_PROTECTED_CONTENT_UNREPRESENTABLE",
        request_sha256: definitionRequestSha256(tooLong),
        findings: [{ field_path: "out_of_scope[0]", measured: 2050, limit: 2048, unit: "bytes" }],
      });
    }
    const excluded = Array.from({ length: 32 }, (_, n) => `Excluded ${n}`);
    const firstExcluded = excluded[0];
    if (firstExcluded === undefined) throw new Error("excluded source missing");
    expect(() =>
      assertDefinitionProtectedContentRepresentable(make(excluded, [firstExcluded]))
    ).not.toThrow();
    const overflow = make(excluded, ["Distinct non-goal"]);
    const fullUnion = make(
      excluded,
      Array.from({ length: 32 }, (_, n) => `Non-goal ${n}`)
    );
    expect(() => assertDefinitionProtectedContentRepresentable(fullUnion)).toThrow(
      "DEFINITION_PROTECTED_CONTENT_UNREPRESENTABLE"
    );
    expect(() => assertDefinitionProtectedContentRepresentable(overflow)).toThrow(
      "DEFINITION_PROTECTED_CONTENT_UNREPRESENTABLE"
    );
    expect(() =>
      DEFINE_START_ADMISSION.prepare(
        {
          schema_version: 2,
          action: "start",
          identity: {
            schema_version: 2,
            run_id: "run-protected-fit",
            session_id: "run-protected-fit",
            playbook: "define",
            engine_owner: "typescript",
          },
          goal: overflow.goal,
          constraints: {
            schema_version: 2,
            request: definitionRequestConstraints(overflow),
            specification_assurance: "semantic_only",
          },
          project_root: process.cwd(),
          trust_profile: "hardened-untrusted",
        },
        {}
      )
    ).toThrow("DEFINITION_PROTECTED_CONTENT_UNREPRESENTABLE");
  });
  it("requires exact linked normative content, not merely a source-coverage assertion", () => {
    const fixture = genericSpecificationFixture();
    expect(() =>
      validateProtectedDefinitionDraft({ request: fixture.request, draft: fixture.keyedDraft })
    ).not.toThrow();
    const missingConstraint = { ...fixture.draft, constraints: [] };
    expect(() =>
      validateProtectedDefinitionDraft({
        request: fixture.request,
        draft: keyedSpecificationDraft(missingConstraint),
      })
    ).toThrow(/hard_constraints\[0\]/u);
    const rewordedNonGoal = {
      ...fixture.draft,
      non_goals: fixture.draft.non_goals.map((item) => ({
        ...item,
        statement: "A weakened paraphrase.",
      })),
    };
    expect(() =>
      validateProtectedDefinitionDraft({
        request: fixture.request,
        draft: keyedSpecificationDraft(rewordedNonGoal),
      })
    ).toThrow(/non_goals\[0\]/u);
    const sourceOnly = {
      ...fixture.draft,
      constraints: fixture.draft.constraints.map((item) => ({ ...item, source_item_indexes: [0] })),
    };
    expect(() =>
      validateProtectedDefinitionDraft({
        request: fixture.request,
        draft: keyedSpecificationDraft(sourceOnly),
      })
    ).toThrow(/hard_constraints\[0\]/u);
  });

  it("derives stable request and discovered question IDs without downgrading materiality", () => {
    const original = genericDefinitionRequest();
    const request = canonicalizeDefinitionRequest({
      goal: original.goal,
      constraints: {
        ...definitionRequestConstraints(original),
        known_uncertainties: [
          { question: "Who approves the transition?", owner: "caller", material: true },
          { question: "When should it happen?", owner: "caller", material: false },
        ],
      },
      exactInputArtifactIds: [],
    });
    const requestBytes = Buffer.from(canonicalJson(request));
    const requestDigest = sha256(requestBytes);
    const ref: ArtifactRef = {
      schema_version: 2,
      artifact_id: `art_${requestDigest}`,
      run_id: "run-questions",
      phase: "intake",
      branch_id: null,
      kind: "definition-request",
      operation_id: "definition-request",
      version: 1,
      producer: "host:request-admission",
      media_type: "application/json",
      content_schema: { schema_id: "penny.definition-request.v1", schema_version: 1 },
      byte_length: requestBytes.length,
      content_digest: requestDigest,
      store_ref: `artifact://sha256/${requestDigest}`,
    };
    const { content_schema: ignoredContentSchema, ...requestRefWithoutSchema } = ref;
    void ignoredContentSchema;
    const orientation: ArtifactRef = {
      ...requestRefWithoutSchema,
      artifact_id: `art_${"a".repeat(64)}`,
      phase: "framing_definition",
      kind: "agent-output",
      producer: "agent:piper",
      operation_id: "orientation",
      content_digest: "a".repeat(64),
      store_ref: `artifact://sha256/${"a".repeat(64)}`,
    };
    const input = {
      request,
      requestRef: ref,
      orientationRef: orientation,
      selectedProfileId: "generic" as const,
      profileSelectionBasis: "Selected by the caller.",
      route: "clarify" as const,
      routeReason: "Caller choice is unresolved.",
      discoveredQuestions: [
        { question: "Which records exist?", owner: "evidence" as const, material: true },
      ],
    };
    const frame = canonicalizeDefinitionFrame(input);
    const firstQuestion = frame.questions[0];
    const secondQuestion = frame.questions[1];
    const discoveredQuestion = input.discoveredQuestions[0];
    if (
      firstQuestion === undefined ||
      secondQuestion === undefined ||
      discoveredQuestion === undefined
    )
      throw new Error("question fixture missing");
    expect(frame.questions.map((q) => q.origin_ref)).toEqual([ref, ref, orientation]);
    expect(frame.questions[0]).toMatchObject({
      material: true,
      owner: "caller",
      source_item_index: definitionRequestSourceItems(request).find(
        (source) => source.kind === "uncertainty"
      )?.ordinal,
    });
    expect(canonicalizeDefinitionFrame(input).questions.map((q) => q.question_id)).toEqual(
      frame.questions.map((q) => q.question_id)
    );
    const changed = canonicalizeDefinitionFrame({
      ...input,
      discoveredQuestions: [
        { ...discoveredQuestion, question: "Which records have been approved?" },
      ],
    });
    expect(changed.questions[2]?.question_id).not.toBe(frame.questions[2]?.question_id);
    expect(() =>
      validateDefinitionFrame(
        { ...frame, questions: [{ ...frame.questions[0], material: false }, frame.questions[1]] },
        request,
        ref,
        orientation
      )
    ).toThrow(/ID or request binding|question identity/u);
    const frameBytes = Buffer.from(canonicalJson(frame));
    const frameDigest = sha256(frameBytes);
    const frameRef: ArtifactRef = {
      ...requestRefWithoutSchema,
      artifact_id: `art_${frameDigest}`,
      phase: "definition_readiness_gate",
      kind: "definition-frame",
      operation_id: "frame",
      producer: "host:definition-framer",
      content_schema: { schema_id: "penny.definition-frame.v2", schema_version: 2 },
      byte_length: frameBytes.length,
      content_digest: frameDigest,
      store_ref: `artifact://sha256/${frameDigest}`,
    };
    const manifestRef: ArtifactRef = { ...frameRef, kind: "definition-source-manifest" };
    const body = {
      schema_id: "penny.definition-clarification-challenge.v1" as const,
      schema_version: 1 as const,
      request_ref: ref,
      manifest_ref: manifestRef,
      frame_ref: frameRef,
      gate_id: "gate-1",
      gate_visit: 1,
      question_ids: [firstQuestion.question_id],
    };
    const challenge = validateDefinitionClarificationChallenge(
      { ...body, challenge_id: stableDefinitionId("definition-challenge", body) },
      frame
    );
    const challengeRef: ArtifactRef = { ...frameRef, kind: "definition-clarification-challenge" };
    expect(
      mapDefinitionGateResponse({
        challenge,
        challengeRef,
        ownerResponseId: "response-1",
        freeText: "A named transition owner.",
      }).answers
    ).toMatchObject([{ disposition: "answered", answer_text: "A named transition owner." }]);
    const partialBody = {
      ...body,
      question_ids: [firstQuestion.question_id, secondQuestion.question_id],
    };
    const partial = validateDefinitionClarificationChallenge(
      { ...partialBody, challenge_id: stableDefinitionId("definition-challenge", partialBody) },
      frame
    );
    expect(
      mapDefinitionGateResponse({
        challenge: partial,
        challengeRef,
        ownerResponseId: "response-2",
        freeText: "A group answer.",
      }).answers
    ).toMatchObject([
      { disposition: "not_answered", answer_text: null },
      { disposition: "not_answered", answer_text: null },
    ]);
    expect(
      mapDefinitionGateResponse({
        challenge,
        challengeRef,
        ownerResponseId: "response-3",
        mappedAnswers: { [firstQuestion.question_id]: null },
      }).answers
    ).toMatchObject([{ disposition: "declined", answer_text: null }]);
  });

  it("checks locator existence and UTF-8 boundaries against exact captured bytes", () => {
    const json = Buffer.from('{"a/b":["é"]}', "utf8");
    expect(() =>
      checkDefinitionSupportLocator({ kind: "json_pointer", pointer: "/a~1b/0" }, json)
    ).not.toThrow();
    expect(() =>
      checkDefinitionSupportLocator({ kind: "json_pointer", pointer: "/a~1b/1" }, json)
    ).toThrow(/does not exist/u);
    expect(() =>
      checkDefinitionSupportLocator({ kind: "json_pointer", pointer: "/a~2b" }, json)
    ).toThrow(/malformed/u);
    const utf8 = Buffer.from("é", "utf8");
    expect(() =>
      checkDefinitionSupportLocator({ kind: "utf8_byte_range", start: 0, end_exclusive: 2 }, utf8)
    ).not.toThrow();
    expect(() =>
      checkDefinitionSupportLocator({ kind: "utf8_byte_range", start: 0, end_exclusive: 1 }, utf8)
    ).toThrow();
    expect(() =>
      checkDefinitionSupportLocator({ kind: "utf8_byte_range", start: 0, end_exclusive: 3 }, utf8)
    ).toThrow(/outside/u);
  });

  it("validates support targets and rejects duplicate claims, reverse links, and oversized selectors", () => {
    const { request, frame, keyedDraft } = genericSpecificationFixture();
    const claim = {
      target: { kind: "request_uncertainty", source_item_index: 2 },
      status: "pending",
      claim: "The answer is still missing.",
      rationale: "Requires the caller's decision.",
      support: [],
    };
    const value = { ...keyedDraft, support_claims: [claim] };
    expect(validateSpecificationDraft(value, { request, frame })).toEqual(value);
    expect(() =>
      validateSpecificationDraft({ ...value, support_claims: [claim, claim] }, { request, frame })
    ).toThrow(/duplicate support claim/u);
    expect(() =>
      validateSpecificationDraft(
        {
          ...value,
          specification: {
            ...value.specification,
            source_coverage: value.specification.source_coverage.map((row) => ({
              ...row,
              product_item_refs: [{ kind: "constraint", index: 0 }],
            })),
          },
        },
        { request, frame }
      )
    ).toThrow(/additional properties/u);
    const locator = { kind: "utf8_byte_range", start: 0, end_exclusive: 16_385 };
    expect(() =>
      validateSpecificationDraft(
        {
          ...value,
          support_claims: [
            {
              ...claim,
              support: [{ support_slot: 0, locator }],
            },
          ],
        },
        { request, frame }
      )
    ).toThrow(/excerpt bound/u);
  });

  it("projects the keyed footer and every exact profile category", () => {
    const contract = specificationDraftPromptContract();
    expect(contract).toContain(canonicalJson(specificationProfile("software")));
    expect(contract).toContain("objective_keys, requirement_keys, reference_keys, standard_key");
    expect(contract).toContain("every reference requires nonempty source_item_indexes");
    expect(contract).not.toContain("decisions and references may omit source links");
    expect(contract).toContain(
      "exact immutable DefinitionSourceManifest ordinals. Do not author product_item_ids"
    );
    expect(contract).toContain(
      "Question claims name the exact question target and carry status and rationale"
    );
    expect(contract).toContain("standard claims target standard_key and carry neither");
    expect(contract).toContain(
      "Every standard requires evidence_artifact_slots: []. A satisfied_with_evidence standard cites exact admitted evidence only via its target-specific support_claims[].support"
    );
    const projected: unknown = JSON.parse(contract);
    expect(projected).toMatchObject({ schema: SpecificationDraftFooterSchema });
  });

  it("projects the real closed lineage schema without inventing a product frame field", () => {
    const text = specificationLineagePromptContract();
    const contract: unknown = JSON.parse(text);
    expect(contract).toMatchObject({ source_lineage_schema: SpecificationLineageSchema });
    expect(text).toContain("artifact metadata upstream_refs");
    expect(text).toContain("after both reviews");
    const fixture = genericSpecificationFixture();
    expect(Object.keys(fixture.specification.source_lineage).sort()).toEqual(
      Object.keys(SpecificationLineageSchema.properties).sort()
    );
    expect(() =>
      validateSpecification({
        ...fixture.specification,
        source_lineage: {
          ...fixture.specification.source_lineage,
          frame_id: fixture.frame.frame_id,
        },
      })
    ).toThrow(/must not have additional properties/u);
    expect(() =>
      validateSpecificationDraft(
        { ...fixture.keyedDraft, source_lineage: fixture.specification.source_lineage },
        { request: fixture.request, frame: fixture.frame }
      )
    ).toThrow(SpecificationDraftValidationError);
  });

  it("keeps real frame and draft lineage mismatches fatal despite the separate frame carrier", () => {
    const fixture = genericSpecificationFixture();
    const input = {
      specification: fixture.specification,
      request: fixture.request,
      frame: fixture.frame,
      requestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
      draftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
      draft: fixture.keyedDraft,
      draftBytes: fixture.draftBytes,
      exactInputArtifactIds: [],
    };
    expect(assertSpecificationLineage(input)).toEqual(fixture.specification);
    expect(() =>
      assertSpecificationLineage({ ...input, draftArtifactId: `art_${"f".repeat(64)}` })
    ).toThrow(/host-sealed lineage diverged/u);
    const otherRequest = canonicalizeDefinitionRequest({
      goal: "Define a different transition.",
      constraints: definitionRequestConstraints(fixture.request),
      exactInputArtifactIds: [],
    });
    const staleFrame = genericDefinitionFrame(otherRequest);
    expect(() => assertSpecificationLineage({ ...input, frame: staleFrame })).toThrow(
      /request binding is stale/u
    );
  });

  it("seals one planning-ready cross-domain specification with exact source coverage", () => {
    const value = genericSpecificationFixture();
    expect(validateDefinitionRequest(value.request)).toEqual(value.request);
    expect(value.frame.schema_version).toBe(2);
    expect(definitionRequestSourceItems(value.request)).toHaveLength(6);
    expect(
      parseSpecificationDraft(value.draftBytes, {
        request: value.request,
        frame: value.frame,
      }).draft
    ).toEqual(value.keyedDraft);
    const specification = validateSpecification(value.specification);
    // R11 adds explicit category applicability to the draft and sealed product.
    expect(sha256(value.draftBytes)).toBe(
      "b04fd946a290dcc4bec2d5c0eba280fefb41cbc3a8c39fd74cd44c506b41e454"
    );
    expect(sha256(canonicalJson(specification))).toBe(
      "fb692beabc5c89ed3c900010ea2d0991bdb642f4df5547e0c930f797ec4a87d9"
    );
    expect(specification.profile.profile_id).toBe("generic");
    expect(specification.planning_handoff.planning_ready).toBe(true);
    expect(specification.planning_started).toBe(false);
    expect(specification.taskification_started).toBe(false);
    expect(specification.execution_started).toBe(false);
    expect(specification.source_coverage).toHaveLength(specification.source_items.length);
    expect(specification.requirements.every((entry) => entry.item_id.length > 0)).toBe(true);
    expect(specification.acceptance_criteria.every((entry) => entry.item_id.length > 0)).toBe(true);
  });

  it("derives reciprocal source coverage from the authoritative item-side links", () => {
    const value = genericSpecificationFixture();
    const specification = value.specification;
    const goalSource = definitionRequestSourceItems(value.request)[0];
    if (goalSource === undefined) throw new Error("goal source fixture is absent");
    const goalCoverage = specification.source_coverage.find(
      (entry) => entry.source_item_id === goalSource.source_item_id
    );
    expect(goalCoverage?.product_item_ids).toEqual(
      [
        specification.objectives.find((entry) =>
          entry.source_item_ids.includes(goalSource.source_item_id)
        )?.item_id,
        specification.requirements.find((entry) =>
          entry.source_item_ids.includes(goalSource.source_item_id)
        )?.item_id,
        specification.acceptance_criteria.find((entry) =>
          entry.source_item_ids.includes(goalSource.source_item_id)
        )?.item_id,
      ].sort()
    );
    expect(goalCoverage?.product_item_ids).not.toContain(specification.non_goals[0]?.item_id);
    const unrelatedItemId = specification.non_goals[0]?.item_id;
    if (unrelatedItemId === undefined) throw new Error("unrelated item fixture is absent");
    const nonReciprocalSpecification = {
      ...specification,
      source_coverage: specification.source_coverage.map((entry) =>
        entry.source_item_id === goalSource.source_item_id
          ? { ...entry, product_item_ids: [unrelatedItemId] }
          : entry
      ),
    };
    expect(() => validateSpecification(nonReciprocalSpecification)).toThrow(
      /is not reciprocal with semantic item source IDs/u
    );
    expect(() =>
      validateCanonicalSpecificationBytes(
        Buffer.from(canonicalJson(nonReciprocalSpecification), "utf8")
      )
    ).toThrow(/is not reciprocal with semantic item source IDs/u);

    const excludedLinkedSource: IndexedSpecificationFixtureDraft = {
      ...value.draft,
      source_coverage: value.draft.source_coverage.map((entry) =>
        entry.source_item_index === 0 ? { ...entry, disposition: "excluded" as const } : entry
      ),
    };
    expect(() =>
      validateIndexedDraft(excludedLinkedSource, {
        request: value.request,
        frame: value.frame,
      })
    ).toThrow(/excluded source ordinal 0 .* is linked/u);

    const incorporatedWithoutItemLink: IndexedSpecificationFixtureDraft = {
      ...value.draft,
      non_goals: [],
    };
    expect(() =>
      validateIndexedDraft(incorporatedWithoutItemLink, {
        request: value.request,
        frame: value.frame,
      })
    ).toThrow(/Incorporated source ordinal 5 .* has no item-side linkage/u);
  });

  it("rejects requests that cannot fit the bounded source index space before projection", () => {
    const baseRequest = genericDefinitionRequest();
    const baseConstraints = definitionRequestConstraints(baseRequest);
    const boundaryConstraints = {
      ...baseConstraints,
      desired_outcomes: Array.from(
        { length: 24 },
        (_, index) => `Boundary desired outcome ${index + 1}.`
      ),
      audiences: Array.from({ length: 16 }, (_, index) => `Boundary audience ${index + 1}.`),
      in_scope: Array.from({ length: 32 }, (_, index) => `Boundary in-scope item ${index + 1}.`),
      out_of_scope: Array.from(
        { length: 32 },
        (_, index) => `Boundary out-of-scope item ${index + 1}.`
      ),
      hard_constraints: Array.from(
        { length: 23 },
        (_, index) => `Boundary hard constraint ${index + 1}.`
      ),
      non_goals: [],
      known_assumptions: [],
      known_uncertainties: [],
      prior_decisions: [],
      standard_hints: [],
    };
    const boundary = canonicalizeDefinitionRequest({
      goal: baseRequest.goal,
      constraints: boundaryConstraints,
      exactInputArtifactIds: [],
    });
    expect(definitionRequestSourceItems(boundary)).toHaveLength(128);
    expect(() =>
      canonicalizeDefinitionRequest({
        goal: baseRequest.goal,
        constraints: {
          ...boundaryConstraints,
          hard_constraints: Array.from(
            { length: 24 },
            (_, index) => `Overflow hard constraint ${index + 1}.`
          ),
        },
        exactInputArtifactIds: [],
      })
    ).toThrow(/may derive at most 128 source items/u);
  });

  it("validates a large source map and valid revision without a model-authored reciprocal table", () => {
    const baseRequest = genericDefinitionRequest();
    const request = canonicalizeDefinitionRequest({
      goal: baseRequest.goal,
      constraints: {
        ...definitionRequestConstraints(baseRequest),
        hard_constraints: Array.from(
          { length: 39 },
          (_, index) => `Preserve large source constraint ${index + 1}.`
        ),
      },
      exactInputArtifactIds: [],
    });
    const { frame } = definitionFrameFixture({
      request,
      selectedProfileId: "generic",
      profileSelectionBasis: "The large fixture remains cross-domain.",
      route: "author",
      routeReason: "The fixture has complete caller-owned intent.",
    });
    const sources = definitionRequestSourceItems(request);
    expect(sources).toHaveLength(44);
    const base = genericSpecificationCore(frame);
    const draft: IndexedSpecificationFixtureDraft = {
      ...base,
      specification_report:
        "This large specification fixture exercises host-projected reciprocal traceability.",
      constraints: sources.map((source) => ({
        statement:
          source.kind === "hard_constraint"
            ? (request.hard_constraints[source.ordinal - 4] ?? "missing hard constraint")
            : `Preserve source ordinal ${source.ordinal}.`,
        source_item_indexes: [source.ordinal],
      })),
      non_goals: [
        {
          statement: "Do not redesign unrelated services.",
          source_item_indexes: [43],
        },
      ],
      source_coverage: sources.map((source) => ({
        source_item_index: source.ordinal,
        disposition: "incorporated" as const,
        rationale: `Source ordinal ${source.ordinal} is represented by an item-side source link.`,
      })),
    };
    expect(() => validateIndexedDraft(draft, { request, frame })).not.toThrow();
    const keyedDraft = keyedSpecificationDraft(draft, request);
    const bytes = serializeSpecificationDraft(keyedDraft);
    const sealed = sealSpecification({
      request,
      frame,
      draft: keyedDraft,
      draftBytes: bytes,
      requestSha256: definitionRequestSha256(request),
      sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
      sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
      exactInputArtifactIds: [],
    });
    expect(sealed.source_coverage).toHaveLength(44);
    expect(sealed.source_coverage.every((entry) => entry.product_item_ids.length > 0)).toBe(true);

    const priorArtifactId = `art_${"a".repeat(64)}`;
    const revisionRequest = canonicalizeDefinitionRequest({
      goal: request.goal,
      constraints: {
        ...definitionRequestConstraints(request),
        mode: "revise",
      },
      exactInputArtifactIds: [priorArtifactId],
    });
    const { frame: revisionFrame } = definitionFrameFixture({
      request: revisionRequest,
      selectedProfileId: "generic",
      profileSelectionBasis: "The revision retains the large generic profile.",
      route: "author",
      routeReason: "The exact prior product and revision intent are supplied.",
    });
    const revisionSources = definitionRequestSourceItems(revisionRequest);
    expect(revisionSources).toHaveLength(45);
    const revisionDraft: IndexedSpecificationFixtureDraft = {
      ...draft,
      specification_report:
        "This standalone revision preserves every prior semantic item and traces the exact prior input.",
      objectives: draft.objectives.map((entry, index) =>
        index === 0 ? { ...entry, source_item_indexes: [...entry.source_item_indexes, 44] } : entry
      ),
      source_coverage: [
        ...draft.source_coverage,
        {
          source_item_index: 44,
          disposition: "incorporated" as const,
          rationale: "The exact prior product anchors the standalone replacement.",
        },
      ],
      supersession_intents: [],
    };
    expect(() =>
      validateIndexedDraft(revisionDraft, {
        request: revisionRequest,
        frame: revisionFrame,
        priorSpecification: sealed,
      })
    ).not.toThrow();
    const keyedRevision = keyedSpecificationDraft(revisionDraft, revisionRequest);
    const revisionBytes = serializeSpecificationDraft(keyedRevision);
    const revised = sealSpecification({
      request: revisionRequest,
      frame: revisionFrame,
      draft: keyedRevision,
      draftBytes: revisionBytes,
      requestSha256: definitionRequestSha256(revisionRequest),
      sourceRequestArtifactId: `art_${"b".repeat(64)}`,
      sourceDraftArtifactId: `art_${"c".repeat(64)}`,
      exactInputArtifactIds: [priorArtifactId],
      priorSpecification: sealed,
      priorSpecificationArtifactId: priorArtifactId,
    });
    expect(
      validateSpecification(revised, { priorSpecification: sealed }).source_coverage
    ).toHaveLength(45);
    expect(revised.supersession).toEqual([]);
    expect(revised.source_coverage.every((entry) => entry.product_item_ids.length > 0)).toBe(true);
  });

  it("accepts meaning-preserving JSON key-order variation in the typed specification footer", () => {
    const value = genericSpecificationFixture();
    const { specification_report: report, ...core } = value.keyedDraft;
    const reorderedCore = Object.fromEntries(Object.entries(core).reverse());
    const bytes = Buffer.from(
      [
        report,
        `SPECIFICATION_CORE:${JSON.stringify(reorderedCore)}`,
        `SUMMARY:{"confidence":"${value.keyedDraft.specification.confidence}","complete":true}`,
      ].join("\n"),
      "utf8"
    );
    expect(
      parseSpecificationDraft(bytes, {
        request: value.request,
        frame: value.frame,
      }).draft
    ).toEqual(value.keyedDraft);
  });

  it("rejects a stale frame after a material definition-request mutation", () => {
    const value = genericSpecificationFixture();
    const mutatedRequest = canonicalizeDefinitionRequest({
      goal: `${value.request.goal} with a materially different acceptance boundary.`,
      constraints: definitionRequestConstraints(value.request),
      exactInputArtifactIds: value.request.input_artifact_ids,
    });
    expect(() =>
      validateSpecificationDraft(value.keyedDraft, {
        request: mutatedRequest,
        frame: value.frame,
      })
    ).toThrow(/DefinitionFrame ID or request binding is stale/u);
  });

  it("makes ambiguous caller intent a durable clarification route instead of evidence acquisition", () => {
    const value = genericSpecificationFixture();
    const { frame } = definitionFrameFixture({
      request: value.request,
      selectedProfileId: "generic",
      profileSelectionBasis: "The domain remains cross-domain.",
      route: "clarify",
      routeReason: "The caller must choose the intended audience boundary.",
      discoveredQuestions: [
        {
          question: "Which audience is authoritative for acceptance?",
          owner: "caller",
          material: true,
        },
      ],
    });
    expect(frame.route).toBe("clarify");
    expect(frame.questions.map((question) => question.question)).toEqual([
      "Which audience is authoritative for acceptance?",
    ]);
    expect(frame.questions.filter((question) => question.owner === "evidence")).toEqual([]);
    expect(() =>
      definitionFrameFixture({
        request: value.request,
        selectedProfileId: "generic",
        profileSelectionBasis: "Evidence cannot choose caller intent.",
        route: "evidence",
        routeReason: "Invalid attempt to outsource caller intent.",
      })
    ).toThrow(/requires an evidence question/u);
  });

  it("rejects missing profile categories, incomplete source coverage, and fabricated schema fields", () => {
    const value = genericSpecificationFixture();
    const missingCategory = {
      ...value.draft,
      requirements: value.draft.requirements.filter((entry) => entry.category !== "quality"),
      acceptance_criteria: value.draft.acceptance_criteria.slice(0, 2),
    };
    expect(() =>
      validateIndexedDraft(missingCategory, {
        request: value.request,
        frame: value.frame,
      })
    ).toThrow(SpecificationDraftValidationError);

    const missingCoverage = {
      ...value.draft,
      source_coverage: value.draft.source_coverage.slice(1),
    };
    expect(() =>
      validateIndexedDraft(missingCoverage, {
        request: value.request,
        frame: value.frame,
      })
    ).toThrow(/Source coverage omits ordinal 0/u);

    expect(() => validateSpecification({ ...value.specification, task_graph: [] })).toThrow(
      /must not have additional properties/u
    );
  });

  it("seals revision as a standalone replacement with exact prior and item supersession", () => {
    const prior = genericSpecificationFixture();
    const priorArtifactId = `art_${"7".repeat(64)}`;
    const request = canonicalizeDefinitionRequest({
      goal: prior.request.goal,
      constraints: {
        run_constraints: [],
        handoff: {
          consumer: "Planning consumers",
          fitness_target: "planning_input",
          clarification_tolerance: "Clarifying questions are acceptable.",
        },
        schema_version: 1,
        mode: "revise",
        requested_profile_id: "generic",
        desired_outcomes: prior.request.desired_outcomes,
        audiences: prior.request.audiences,
        in_scope: prior.request.in_scope,
        out_of_scope: prior.request.out_of_scope,
        hard_constraints: prior.request.hard_constraints,
        non_goals: prior.request.non_goals,
        known_assumptions: prior.request.known_assumptions,
        known_uncertainties: prior.request.known_uncertainties,
        prior_decisions: prior.request.prior_decisions,
        standard_hints: prior.request.standard_hints,
      },
      exactInputArtifactIds: [priorArtifactId],
    });
    const { frame } = definitionFrameFixture({
      request,
      selectedProfileId: "generic",
      profileSelectionBasis: "The revision retains the exact prior generic profile.",
      route: "author",
      routeReason: "The requested revision is explicit.",
    });
    const priorRequirement = prior.specification.requirements.find(
      (entry) => entry.category === "outcome"
    );
    const priorCriterion = prior.specification.acceptance_criteria.find((entry) =>
      priorRequirement === undefined
        ? false
        : entry.requirement_ids.includes(priorRequirement.item_id)
    );
    if (priorRequirement === undefined || priorCriterion === undefined) {
      throw new Error("prior revision fixtures are incomplete");
    }
    const base = genericSpecificationCore(frame);
    const draft: IndexedSpecificationFixtureDraft = {
      specification_report:
        "This complete replacement tightens the outcome requirement while preserving every other prior item.",
      ...base,
      objectives: base.objectives.map((entry, index) =>
        index === 0 ? { ...entry, source_item_indexes: [...entry.source_item_indexes, 6] } : entry
      ),
      requirements: base.requirements.map((entry, index) =>
        index === 0
          ? {
              ...entry,
              statement: "The transition specification must define a reviewable target outcome.",
            }
          : entry
      ),
      source_coverage: [
        ...base.source_coverage,
        {
          source_item_index: 6,
          disposition: "incorporated" as const,
          rationale: "The exact prior specification anchors this complete replacement.",
        },
      ],
      supersession_intents: [
        {
          prior_item_id: priorRequirement.item_id,
          replacement: { kind: "requirement", index: 0 },
          reason: "The outcome requirement is tightened for objective reviewability.",
        },
        {
          prior_item_id: priorCriterion.item_id,
          replacement: { kind: "acceptance_criterion", index: 0 },
          reason: "The criterion is rebound to the tightened requirement.",
        },
      ],
    };
    expect(() =>
      validateIndexedDraft(
        { ...draft, supersession_intents: [] },
        { request, frame, priorSpecification: prior.specification }
      )
    ).toThrow(/revision silently drops prior item/u);
    const keyedDraft = keyedSpecificationDraft(draft, request);
    const bytes = serializeSpecificationDraft(keyedDraft);
    const revised = sealSpecification({
      request,
      frame,
      draft: keyedDraft,
      draftBytes: bytes,
      requestSha256: definitionRequestSha256(request),
      sourceRequestArtifactId: `art_${"8".repeat(64)}`,
      sourceDraftArtifactId: `art_${"9".repeat(64)}`,
      exactInputArtifactIds: [priorArtifactId],
      priorSpecification: prior.specification,
      priorSpecificationArtifactId: priorArtifactId,
    });
    expect(validateSpecification(revised, { priorSpecification: prior.specification })).toEqual(
      revised
    );
    expect(revised.supersedes_specification_ids).toEqual([prior.specification.specification_id]);
    expect(revised.supersession.map((entry) => entry.prior_item_id)).toEqual(
      expect.arrayContaining([priorRequirement.item_id, priorCriterion.item_id])
    );
    expect(revised.source_lineage.prior_specification_artifact_id).toBe(priorArtifactId);
    expect(revised.request.mode).toBe("revise");

    // A null replacement and a keyed replacement can be authored in any order.
    const removal = {
      prior_item_id: priorCriterion.item_id,
      replacement: null,
      reason: "The earlier criterion is explicitly retired.",
    };
    const mixedDraft = keyedSpecificationDraft(
      {
        ...draft,
        supersession_intents: [
          removal,
          ...draft.supersession_intents.filter(
            (intent) => intent.prior_item_id !== removal.prior_item_id
          ),
        ],
      },
      request
    );
    expect(
      validateSpecificationDraft(mixedDraft, {
        request,
        frame,
        priorSpecification: prior.specification,
      })
    ).toEqual(mixedDraft);
    const mixed = sealSpecification({
      request,
      frame,
      draft: mixedDraft,
      draftBytes: serializeSpecificationDraft(mixedDraft),
      requestSha256: definitionRequestSha256(request),
      sourceRequestArtifactId: `art_${"8".repeat(64)}`,
      sourceDraftArtifactId: `art_${"9".repeat(64)}`,
      exactInputArtifactIds: [priorArtifactId],
      priorSpecification: prior.specification,
      priorSpecificationArtifactId: priorArtifactId,
    });
    expect(
      mixed.supersession.find((entry) => entry.prior_item_id === removal.prior_item_id)
    ).toMatchObject({ replacement_item_id: null });
  });

  it("round-trips the published V3 footer and does not silently discard a report in JSON", () => {
    const fixture = genericSpecificationFixture();
    const draft = keyedSpecificationDraft(fixture.draft, fixture.request);
    const text = Buffer.from(serializeSpecificationDraft(draft)).toString("utf8");
    const lines = text.split("\n");
    const footerLine = lines.at(-2);
    if (footerLine === undefined) throw new Error("missing footer");
    const footer = validateContract(
      SpecificationDraftFooterSchema,
      JSON.parse(footerLine.slice("SPECIFICATION_CORE:".length)),
      "serialized Define footer"
    );
    expect(Object.keys(footer).sort()).toEqual([
      "schema_version",
      "specification",
      "support_claims",
    ]);
    expect(parseSpecificationDraftCandidate(Buffer.from(`${text}\n`)).draft).toEqual(draft);
    const embedded = text.replace(
      footerLine,
      `SPECIFICATION_CORE:${canonicalJson({ ...footer, specification_report: "A different report." })}`
    );
    expect(() => parseSpecificationDraftCandidate(Buffer.from(embedded))).toThrow(
      /SCHEMA_INVALID.*specification_report belongs in the prose/u
    );
    expect(parseSpecificationDraftCandidate(Buffer.from(embedded), "replay").draft).toEqual(draft);
    for (const malformed of [
      `\ufeff${text}`,
      `${text}\n\n`,
      `${text}\nTrailing text.`,
      `SUMMARY:{}\n${text}`,
      text.replace(footerLine, `${footerLine}\n${footerLine}`),
    ]) {
      expect(() => parseSpecificationDraftCandidate(Buffer.from(malformed))).toThrow(
        /FRAMING_INVALID/u
      );
    }
    expect(() =>
      parseSpecificationDraftCandidate(
        Buffer.from(text.replace("SUMMARY:", `SUMMARY:${" ".repeat(256)}`))
      )
    ).toThrow(/SUMMARY line exceeds 256 UTF-8 bytes/u);
  });

  it("diagnoses keyed V3 relational defects at stable semantic paths", () => {
    const fixture = genericSpecificationFixture();
    const requestBytes = Buffer.from(canonicalJson(fixture.request));
    const requestDigest = sha256(requestBytes);
    const requestRef: ArtifactRef = {
      schema_version: 2,
      artifact_id: `art_${requestDigest}`,
      run_id: "run-define-v3-diagnostic",
      phase: "intake",
      branch_id: null,
      kind: "definition-request",
      operation_id: "definition-request",
      version: 1,
      producer: "host:request-admission",
      media_type: "application/json",
      content_schema: { schema_id: "penny.definition-request.v1", schema_version: 1 },
      byte_length: requestBytes.length,
      content_digest: requestDigest,
      store_ref: `artifact://sha256/${requestDigest}`,
    };
    const { content_schema: ignoredRequestSchema, ...requestRefWithoutSchema } = requestRef;
    void ignoredRequestSchema;
    const orientationRef: ArtifactRef = {
      ...requestRefWithoutSchema,
      artifact_id: `art_${"a".repeat(64)}`,
      phase: "framing_definition",
      kind: "agent-output",
      operation_id: "orientation",
      producer: "agent:piper",
      byte_length: 1,
      content_digest: "a".repeat(64),
      store_ref: `artifact://sha256/${"a".repeat(64)}`,
    };
    const frame = canonicalizeDefinitionFrame({
      request: fixture.request,
      requestRef,
      orientationRef,
      selectedProfileId: "generic",
      profileSelectionBasis: "The caller selected generic.",
      route: "author",
      routeReason: "The brief is bounded.",
      discoveredQuestions: [],
    });
    const keyed = keyedSpecificationDraft(fixture.draft, fixture.request);
    const duplicateKey = keyed.specification.requirements[0]?.draft_key;
    if (duplicateKey === undefined) throw new Error("V3 requirement fixture is absent");
    const broken = {
      ...keyed,
      specification: {
        ...keyed.specification,
        requirements: keyed.specification.requirements.map((entry, index) =>
          index === 1 ? { ...entry, draft_key: duplicateKey } : entry
        ),
      },
    };
    try {
      parseSpecificationDraft(serializeSpecificationDraft(broken), {
        request: fixture.request,
        frame,
      });
      throw new Error("broken keyed draft was accepted");
    } catch (error) {
      if (!(error instanceof SpecificationDraftValidationError)) throw error;
      expect(error.failureClass).toBe("SEMANTIC_INVALID");
      expect(error.sealIssues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "DUPLICATE_DRAFT_KEY",
            path: `/specification/requirements/by-key/${duplicateKey}`,
          }),
          expect.objectContaining({
            code: "UNKNOWN_REQUIREMENT_KEY",
            path: "/specification/acceptance_criteria/by-key/ac-2/requirement_keys",
          }),
        ])
      );
    }
  });

  it("pins a host-derived 46-source namespace and diagnoses exact missing kinds without padding", () => {
    const fixture = fortySixSourceFixture();
    const sources = definitionRequestSourceItems(fixture.request);
    expect(sources).toHaveLength(46);
    expect(sources.slice(39, 43).map((s) => s.kind)).toEqual(Array(4).fill("prior_decision"));
    expect(sources.slice(43).map((s) => s.kind)).toEqual(Array(3).fill("standard_hint"));
    const bytes = Buffer.from(canonicalJson(fixture.request));
    const digest = sha256(bytes);
    const ref: ArtifactRef = {
      schema_version: 2,
      artifact_id: `art_${digest}`,
      run_id: "run-define-46",
      phase: "intake",
      branch_id: null,
      kind: "definition-request",
      operation_id: "definition-request",
      version: 1,
      producer: "host:request-admission",
      media_type: "application/json",
      content_schema: { schema_id: "penny.definition-request.v1", schema_version: 1 },
      byte_length: bytes.byteLength,
      content_digest: digest,
      store_ref: `artifact://sha256/${digest}`,
    };
    const manifest = definitionSourceManifest(fixture.request, ref);
    expect(manifest).toMatchObject({ request_ref: ref, request_sha256: digest, source_count: 46 });
    expect(manifest.sources).toEqual(sources);
    expect(validateDefinitionSourceManifest(manifest, fixture.request, ref)).toEqual(manifest);
    expect(() =>
      definitionSourceManifest(fixture.request, {
        ...ref,
        content_digest: "f".repeat(64),
      })
    ).toThrow(/exact admitted request ref/u);
    expect(() =>
      validateDefinitionSourceManifest({ ...manifest, source_count: 45 }, fixture.request, ref)
    ).toThrow(/ordered source inventory diverged/u);
    expect(() =>
      validateDefinitionSourceManifest(
        { ...manifest, sources: [...sources].reverse() },
        fixture.request,
        ref
      )
    ).toThrow(/ordered source inventory diverged/u);
    for (const [draft, missing] of [
      [fixture.first, 45],
      [fixture.replacement, 4],
    ] as const) {
      try {
        validateIndexedDraft(draft, { request: fixture.request, frame: fixture.frame });
        throw new Error("incomplete fixture was accepted");
      } catch (error) {
        if (!(error instanceof SpecificationDraftValidationError)) throw error;
        expect(error.failureClass).toBe("SEMANTIC_INVALID");
        const missingSources = error.sealIssues.filter(
          (issue) => issue.code === "MISSING_SOURCE_ORDINAL"
        );
        expect(missingSources).toHaveLength(missing);
        if (missing === 4) {
          expect(missingSources.map((issue) => issue.source_ordinals)).toEqual([
            [42],
            [43],
            [44],
            [45],
          ]);
          expect(missingSources[0]?.detail).toContain("42 (prior_decision)");
          expect(
            missingSources.slice(1).every((issue) => issue.detail.includes("standard_hint"))
          ).toBe(true);
        }
      }
    }
    const repaired = fixture.repaired;
    expect(() =>
      validateIndexedDraft(repaired, { request: fixture.request, frame: fixture.frame })
    ).not.toThrow();
    const keyedDraft = keyedSpecificationDraft(repaired, fixture.request);
    const draftBytes = serializeSpecificationDraft(keyedDraft);
    const specification = sealSpecification({
      request: fixture.request,
      frame: fixture.frame,
      draft: keyedDraft,
      draftBytes,
      requestSha256: definitionRequestSha256(fixture.request),
      sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
      sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
      exactInputArtifactIds: [],
    });
    expect(validateSpecification(specification).source_coverage).toHaveLength(46);
    try {
      validateIndexedDraft(
        {
          ...repaired,
          source_coverage: repaired.source_coverage.map((row, i) =>
            i === 45 ? { ...row, source_item_index: 0 } : row
          ),
        },
        { request: fixture.request, frame: fixture.frame }
      );
      throw new Error("duplicate ordinal was accepted");
    } catch (error) {
      if (!(error instanceof SpecificationDraftValidationError)) throw error;
      expect(error.sealIssues).toContainEqual(
        expect.objectContaining({
          code: "DUPLICATE_SOURCE_ORDINAL",
          path: "/specification/source_coverage/45/source_item_index",
          source_ordinals: [0],
        })
      );
    }
    expect(() =>
      validateIndexedDraft(
        {
          ...repaired,
          source_coverage: repaired.source_coverage.map((row, i) =>
            i === 45 ? { ...row, source_item_index: 46 } : row
          ),
        },
        { request: fixture.request, frame: fixture.frame }
      )
    ).toThrow(/Source coverage ordinal 46 is outside source_count/u);
  });

  it.each([
    "objective",
    "requirement",
    "acceptance_criterion",
    "constraint",
    "non_goal",
    "assumption",
    "risk",
    "open_question",
    "standard",
    "design_decision",
    "reference",
  ] as const)("rejects %s projected seed collisions before sealing", (kind) => {
    const fixture = genericSpecificationFixture();
    const base = fixture.draft;
    const objective = base.objectives[0];
    const requirement = base.requirements[0];
    const criterion = base.acceptance_criteria[0];
    const constraint = base.constraints[0];
    const nonGoal = base.non_goals[0];
    if (
      objective === undefined ||
      requirement === undefined ||
      criterion === undefined ||
      constraint === undefined ||
      nonGoal === undefined
    )
      throw new Error("collision fixtures are incomplete");
    // Both rows have the same ID seed but distinct source links: no whole-object duplicate.
    const linked = { source_item_indexes: [1] };
    const draft: IndexedSpecificationFixtureDraft =
      kind === "design_decision"
        ? {
            ...base,
            design_decisions: [0, 1].map((index) => ({
              draft_key: `decision-${index}`,
              statement: "Propose the same choice.",
              decision_status: "proposed",
              evidence_status: "none",
              basis: "Candidate only.",
              change_trigger: "New information.",
              reference_keys: [],
              requirement_keys: [],
              source_item_indexes: [index],
            })),
          }
        : kind === "reference"
          ? {
              ...base,
              references: [0, 1].map((index) => ({
                draft_key: `reference-${index}`,
                label: "Request",
                locator: "Request section",
                source_item_indexes: [index],
              })),
            }
          : kind === "objective"
            ? {
                ...base,
                objectives: [...base.objectives, { ...objective, ...linked }],
              }
            : kind === "requirement"
              ? {
                  ...base,
                  requirements: [
                    ...base.requirements,
                    { ...requirement, source_item_indexes: [0] },
                  ],
                  acceptance_criteria: [
                    ...base.acceptance_criteria,
                    {
                      statement: "Check duplicate requirement",
                      observation: "Both references project equally.",
                      requirement_indexes: [3],
                      source_item_indexes: [0],
                    },
                  ],
                }
              : kind === "acceptance_criterion"
                ? {
                    ...base,
                    acceptance_criteria: [
                      ...base.acceptance_criteria,
                      { ...criterion, source_item_indexes: [0] },
                    ],
                  }
                : kind === "constraint"
                  ? {
                      ...base,
                      constraints: [...base.constraints, { ...constraint, ...linked }],
                    }
                  : kind === "non_goal"
                    ? {
                        ...base,
                        non_goals: [...base.non_goals, { ...nonGoal, ...linked }],
                      }
                    : kind === "assumption"
                      ? {
                          ...base,
                          assumptions: [
                            { statement: "Synthetic assumption", source_item_indexes: [0] },
                            { statement: "Synthetic assumption", ...linked },
                          ],
                        }
                      : kind === "risk"
                        ? {
                            ...base,
                            risks: [
                              {
                                statement: "Synthetic risk",
                                impact: "bounded",
                                mitigation: "inspect",
                                source_item_indexes: [0],
                              },
                              {
                                statement: "Synthetic risk",
                                impact: "bounded",
                                mitigation: "inspect",
                                ...linked,
                              },
                            ],
                          }
                        : kind === "open_question"
                          ? {
                              ...base,
                              open_questions: [
                                {
                                  question: "Synthetic question?",
                                  owner: "caller",
                                  blocking: false,
                                  source_item_indexes: [0],
                                },
                                {
                                  question: "Synthetic question?",
                                  owner: "caller",
                                  blocking: false,
                                  ...linked,
                                },
                              ],
                            }
                          : {
                              ...base,
                              standards_status: [
                                {
                                  category: "synthetic",
                                  standard: "Synthetic standard",
                                  status: "identified",
                                  rationale: "Admitted hint",
                                  evidence_artifact_slots: [],
                                  source_item_indexes: [0],
                                },
                                {
                                  category: "synthetic",
                                  standard: "Synthetic standard",
                                  status: "identified",
                                  rationale: "Admitted hint",
                                  evidence_artifact_slots: [],
                                  ...linked,
                                },
                              ],
                            };
    const input = { request: fixture.request, frame: fixture.frame };
    const keyedDraft = keyedSpecificationDraft(draft, input.request);
    expect(() => validateSpecificationDraft(keyedDraft, input)).toThrow(
      new RegExp(`${kind} projected stable ID collision`, "u")
    );
    try {
      validateSpecificationDraft(keyedDraft, input);
      throw new Error("unexpected acceptance");
    } catch (error) {
      expect(error).toBeInstanceOf(SpecificationDraftValidationError);
      if (!(error instanceof SpecificationDraftValidationError)) throw error;
      expect(error.failureClass).toBe("PROJECTION_INVALID");
    }
    expect(() =>
      sealSpecification({
        ...input,
        draft: keyedDraft,
        draftBytes: serializeSpecificationDraft(keyedDraft),
        requestSha256: definitionRequestSha256(fixture.request),
        sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
        sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
        exactInputArtifactIds: [],
      })
    ).toThrow(SpecificationDraftValidationError);
  });

  it("admits 128 sources and refuses 129 before authoring", () => {
    const fixture = fortySixSourceFixture();
    const base = definitionRequestConstraints(fixture.request);
    const constraints = {
      ...base,
      hard_constraints: Array.from({ length: 64 }, (_, i) => `Bounded condition ${i}.`),
      desired_outcomes: Array.from({ length: 24 }, (_, i) => `Outcome ${i}.`),
      audiences: Array.from({ length: 16 }, (_, i) => `Audience ${i}.`),
      in_scope: Array.from({ length: 11 }, (_, i) => `Scope ${i}.`),
    };
    const request = canonicalizeDefinitionRequest({
      goal: fixture.request.goal,
      constraints,
      exactInputArtifactIds: [],
    });
    expect(definitionRequestSourceItems(request).map((source) => source.ordinal)).toEqual(
      Array.from({ length: 128 }, (_, i) => i)
    );
    expect(() =>
      canonicalizeDefinitionRequest({
        goal: fixture.request.goal,
        constraints: {
          ...constraints,
          in_scope: [...constraints.in_scope, "One source too many."],
        },
        exactInputArtifactIds: [],
      })
    ).toThrow(/may derive at most 128 source items/u);
  });

  it("keeps malformed trusted operands out of the author-correctable draft path", () => {
    const fixture = genericSpecificationFixture();
    const other = canonicalizeDefinitionRequest({
      goal: "An unrelated request",
      constraints: definitionRequestConstraints(fixture.request),
      exactInputArtifactIds: [],
    });
    expect(() =>
      validateSpecificationDraft(fixture.keyedDraft, { request: other, frame: fixture.frame })
    ).toThrow(/DefinitionFrame ID or request binding is stale/u);
  });

  it("requires canonical exact bytes and rejects stable-ID or no-execution tampering", () => {
    const value = genericSpecificationFixture();
    const bytes = Buffer.from(canonicalJson(value.specification), "utf8");
    const digest = sha256(bytes);
    const ref: ArtifactRef = {
      schema_version: 2,
      artifact_id: `art_${digest}`,
      run_id: "run-define-contract",
      phase: "sealing_specification",
      branch_id: null,
      kind: "specification",
      operation_id: "sealed-specification",
      version: 1,
      producer: "host:specification-sealer",
      media_type: "application/json",
      content_schema: { schema_id: "penny.specification.v1", schema_version: 1 },
      byte_length: bytes.byteLength,
      content_digest: digest,
      store_ref: `artifact://sha256/${digest}`,
    };
    expect(validateCanonicalSpecificationBytes(bytes, ref)).toEqual(value.specification);
    expect(() =>
      validateCanonicalSpecificationBytes(Buffer.from(`${canonicalJson(value.specification)}\n`))
    ).toThrow(/not canonical JSON/u);
    expect(() =>
      validateSpecification({ ...value.specification, specification_id: "specification-tampered" })
    ).toThrow(/specification_id is invalid/u);
    expect(() =>
      validateSpecification({ ...value.specification, execution_started: true })
    ).toThrow();
  });
});
