#!/usr/bin/env node
/**
 * Regression tests for advisory workflow autonomy boundaries.
 * Run: node --test .claude/hooks/__tests__/advisory-boundary-policy.test.cjs
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const {
  getSessionTempPath,
  writeSessionState
} = require('../lib/ck-config-utils.cjs');

const REPO_ROOT = path.join(__dirname, '..', '..', '..');
const COOK_AFTER_PLAN_HOOK = path.join(__dirname, '..', 'chain-reminder.cjs');
const PLAN_REFERENCES = [
  '.claude/skills/plan/SKILL.md',
  '.claude/skills/plan/references/workflow-modes.md',
  '.claude/skills/plan/references/validate-workflow.md',
  '.claude/skills/plan/references/red-team-workflow.md',
  '.claude/skills/plan/references/task-management.md',
  '.claude/skills/plan/references/verification-roles.md'
];

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

describe('advisory boundary policy', () => {
  it('plan completion hook stops at user choice instead of mandatory cook automation', () => {
    const result = spawnSync(process.execPath, [COOK_AFTER_PLAN_HOOK], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      input: JSON.stringify({
        hook_event_name: 'SubagentStop',
        matcher: 'Plan',
        agent_type: 'planner'
      }),
      env: {
        ...process.env,
        CLAUDE_ENV_FILE: '',
        CK_SESSION_ID: ''
      }
    });

    assert.strictEqual(result.status, 0, result.stderr);
    assert.match(result.stdout, /Planning complete/i);
    assert.match(result.stdout, /implement/i);
    assert.match(result.stdout, /validate/i);
    assert.match(result.stdout, /red-team/i);
    assert.doesNotMatch(result.stdout, /MUST invoke/i);
    assert.doesNotMatch(result.stdout, /\/cook\s+--auto/i);
  });

  it('plan completion hook includes absolute plan path without auto mode', () => {
    const sessionId = `advisory-boundary-${Date.now()}`;
    const planDir = path.join(REPO_ROOT, 'plans', '260428-1614-hook-autonomy-boundaries');

    try {
      assert.strictEqual(writeSessionState(sessionId, { activePlan: planDir }), true);

      const result = spawnSync(process.execPath, [COOK_AFTER_PLAN_HOOK], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        input: JSON.stringify({
          hook_event_name: 'SubagentStop',
          matcher: 'Plan',
          agent_type: 'planner'
        }),
        env: {
          ...process.env,
          CLAUDE_ENV_FILE: '',
          CK_SESSION_ID: sessionId
        }
      });

      assert.strictEqual(result.status, 0, result.stderr);
      assert.match(result.stdout, new RegExp(`${planDir.replace(/\\/g, '/').replace(/[.*+?^${}()|[\]]/g, '\\$&')}/plan\\.md`));
      assert.doesNotMatch(result.stdout, /\/cook\s+--auto/i);
    } finally {
      fs.rmSync(getSessionTempPath(sessionId), { force: true });
    }
  });

  it('plan advisory references do not default to cook auto mode', () => {
    for (const relativePath of PLAN_REFERENCES) {
      const content = readRepoFile(relativePath);
      assert.doesNotMatch(
        content,
        /\/cook\s+--auto/i,
        `${relativePath} must not recommend default /cook --auto`
      );
      assert.doesNotMatch(
        content,
        /safe to skip review gates/i,
        `${relativePath} must not equate validation success with implementation approval`
      );
      assert.doesNotMatch(
        content,
        /Output Cook Command/i,
        `${relativePath} must not describe plan output as an implementation handoff`
      );
    }
  });

  it('bootstrap fast/default modes do not imply autonomous cook execution', () => {
    const bootstrapSkill = readRepoFile('.claude/skills/bootstrap/SKILL.md');
    const fastWorkflow = readRepoFile('.claude/skills/bootstrap/references/workflow-fast.md');
    const parallelWorkflow = readRepoFile('.claude/skills/bootstrap/references/workflow-parallel.md');
    const sharedPhases = readRepoFile('.claude/skills/bootstrap/references/shared-phases.md');

    assert.doesNotMatch(bootstrapSkill, /default\s+`--auto`/i);
    assert.doesNotMatch(bootstrapSkill, /\| `--fast`[^\n]*`--auto`/i);
    assert.match(bootstrapSkill, /default\s+`--full`/i);
    assert.match(bootstrapSkill, /explicit autonomous implementation/i);

    assert.doesNotMatch(fastWorkflow, /\/cook\s+--auto/i);
    assert.doesNotMatch(fastWorkflow, /Fully autonomous from start to finish/i);
    assert.doesNotMatch(fastWorkflow, /Skips all review gates/i);
    assert.match(fastWorkflow, /keeps review gates/i);

    assert.doesNotMatch(parallelWorkflow, /No user gate\s+—\s+proceed to implementation/i);
    assert.match(parallelWorkflow, /Keep cook review gates/i);

    assert.doesNotMatch(sharedPhases, /auto-commit.*without asking/i);
    assert.match(sharedPhases, /speed mode does not imply git automation/i);
  });

  it('task management docs describe cook as user-approved continuation', () => {
    const taskManagement = readRepoFile('.claude/skills/plan/references/task-management.md');

    assert.doesNotMatch(taskManagement, /Cook Handoff Protocol/i);
    assert.doesNotMatch(taskManagement, /planning\s+→\s+cook immediately/i);
    assert.match(taskManagement, /User-Approved Cook Continuation/i);
    assert.match(taskManagement, /asks the user which next step/i);
  });

  it('validate and red-team workflows require a whole-plan consistency sweep before cook', () => {
    const planSkill = readRepoFile('.claude/skills/plan/SKILL.md');
    const validateWorkflow = readRepoFile('.claude/skills/plan/references/validate-workflow.md');
    const redTeamWorkflow = readRepoFile('.claude/skills/plan/references/red-team-workflow.md');
    const verificationRoles = readRepoFile('.claude/skills/plan/references/verification-roles.md');

    assert.match(planSkill, /Whole-Plan Consistency Gate/);
    assert.match(planSkill, /Load: `references\/verification-roles\.md`/);
    assert.match(planSkill, /re-read `plan\.md` and every `phase-\*\.md` file/i);
    assert.match(planSkill, /Do not recommend cook until the whole-plan consistency sweep reports zero unresolved contradictions/i);

    for (const [label, content] of [
      ['validate workflow', validateWorkflow],
      ['red-team workflow', redTeamWorkflow]
    ]) {
      assert.match(
        content,
        /Whole-Plan Consistency Sweep/,
        `${label} must run the final whole-plan consistency sweep`
      );
      assert.match(
        content,
        /re-read `plan\.md` and every `phase-\*\.md` file/i,
        `${label} must reread the full plan after edits`
      );
      assert.match(
        content,
        /unresolved contradictions/i,
        `${label} must block cook when contradictions remain`
      );
      assert.match(
        content,
        /Never recommend cooking until the whole-plan consistency sweep has no unresolved contradictions/i,
        `${label} must gate implementation on consistency`
      );
    }

    assert.match(verificationRoles, /Whole-Plan Consistency Sweep/);
    assert.match(verificationRoles, /Prevent iterative validate\/red-team edits/i);
    assert.match(verificationRoles, /Search all plan files for old terms/i);
    assert.match(verificationRoles, /Unresolved contradictions: N/);
  });

  it('plan requires reading all generated plan stubs before writing replacements', () => {
    const planSkill = readRepoFile('.claude/skills/plan/SKILL.md');
    const planOrganization = readRepoFile('.claude/skills/plan/references/plan-organization.md');

    assert.match(planSkill, /Existing-file write guard/);
    assert.match(planSkill, /Mandatory Existing-File Read Pass/);
    assert.match(planSkill, /Read `plan\.md`/);
    assert.match(planSkill, /Read every existing `phase-\*\.md`/);
    assert.match(planSkill, /Do not draft or submit a full phase body/);
    assert.match(planSkill, /has not been read in the current session/);

    assert.match(planOrganization, /Read generated files before writing content/);
    assert.match(planOrganization, /find \{plan-dir\}/);
    assert.match(planOrganization, /read `plan\.md` and every listed `phase-\*\.md` stub/i);
    assert.match(planOrganization, /rejects Write calls to existing files that were not read first/i);
  });

  it('red-team workflows require descriptive report artifact names', () => {
    const redTeamWorkflow = readRepoFile('.claude/skills/plan/references/red-team-workflow.md');
    const redTeamPersonas = readRepoFile('.claude/skills/plan/references/red-team-personas.md');

    assert.match(redTeamWorkflow, /`reports\/` directory/i);
    assert.match(redTeamWorkflow, /from-code-reviewer-to-planner-red-team-security-adversary-plan-review-report\.md/);
    assert.match(redTeamWorkflow, /Never use generic names such as `red-team-review\.md`/);
    assert.match(redTeamWorkflow, /retry immediately with a descriptive filename/i);

    assert.match(redTeamPersonas, /provided reports path/i);
    assert.match(redTeamPersonas, /from-code-reviewer-to-planner-red-team-\{lens-name\}-plan-review-report\.md/);
    assert.match(redTeamPersonas, /Do not invent generic report filenames such as red-team-review\.md/);
  });

  it('red-team evidence is verified, and absence counts as evidence', () => {
    const redTeamWorkflow = readRepoFile('.claude/skills/plan/references/red-team-workflow.md');
    const redTeamPersonas = readRepoFile('.claude/skills/plan/references/red-team-personas.md');
    const validateWorkflow = readRepoFile('.claude/skills/plan/references/validate-workflow.md');
    const mirroredWorkflow = readRepoFile('.agents/skills/plan/references/red-team-workflow.md');

    // A missing control has no line to cite — the defect IS the missing line.
    // The old filter threw those away unread, which is the most dangerous class of finding.
    assert.match(
      redTeamWorkflow,
      /negative evidence/i,
      'the evidence filter must accept a reproducible empty search as evidence'
    );
    assert.match(redTeamWorkflow, /0 matches/);

    // A citation nobody opens is a citation a model can invent.
    assert.match(
      redTeamWorkflow,
      /open the file at that line/i,
      'adjudication must verify each citation before judging merit'
    );
    assert.match(
      redTeamWorkflow,
      /unreliable/i,
      'a fabricated citation must taint its author, not just the one finding'
    );

    // Red-team must emit the block validate is supposed to consume.
    assert.match(redTeamWorkflow, /### Verification Results/);
    assert.match(redTeamPersonas, /### Verification Results/);
    assert.doesNotMatch(
      redTeamPersonas,
      /Findings without codebase evidence = automatically rejected during adjudication/,
      'the blanket auto-reject must admit the negative-evidence form'
    );

    // Validate must stop skipping its verification pass on a bare heading.
    assert.match(
      validateWorkflow,
      /### Verification Results/,
      "validate's skip guard must key on the block, not the section heading"
    );
    assert.match(validateWorkflow, /Failed: 0/);

    assert.match(mirroredWorkflow, /negative evidence/i);
  });

  it('red-team picks lenses by plan content and never drops a verification role', () => {
    const redTeamWorkflow = readRepoFile('.claude/skills/plan/references/red-team-workflow.md');
    const redTeamPersonas = readRepoFile('.claude/skills/plan/references/red-team-personas.md');

    assert.doesNotMatch(redTeamWorkflow, /Scope & Complexity Critic/);
    assert.doesNotMatch(redTeamPersonas, /Scope & Complexity Critic/);
    assert.doesNotMatch(redTeamWorkflow, /\| Phase Count \| Reviewers/);
    assert.doesNotMatch(redTeamPersonas, /Tier precedence rule/);
    for (const role of ['Contract Verifier', 'Flow Tracer', 'Scope Auditor', 'Fact Checker']) {
      assert.match(redTeamPersonas, new RegExp(role), `${role} must stay owned by a lens`);
    }

    assert.ok(
      redTeamWorkflow.indexOf('Evidence Filter') < redTeamWorkflow.indexOf('Cap at 15'),
      'evidence filter must run before the cap'
    );

    const mirroredWorkflow = readRepoFile('.agents/skills/plan/references/red-team-workflow.md');
    const mirroredPersonas = readRepoFile('.agents/skills/plan/references/red-team-personas.md');
    assert.doesNotMatch(mirroredWorkflow, /Scope & Complexity Critic/);
    assert.doesNotMatch(mirroredPersonas, /Scope & Complexity Critic/);
  });

  it('red-team findings are readable and pass a realism gate', () => {
    const redTeamWorkflow = readRepoFile('.claude/skills/plan/references/red-team-workflow.md');
    const redTeamPersonas = readRepoFile('.claude/skills/plan/references/red-team-personas.md');

    assert.doesNotMatch(redTeamPersonas, /5-10 findings/);
    assert.doesNotMatch(redTeamPersonas, /DESTROY/);
    for (const field of [/Zero is a valid answer/, /Triggered by/, /What happens/, /If ignored/]) {
      assert.match(redTeamPersonas, field);
    }
    for (const gate of [/Realism gate/, /Already-lost premise/, /Generic hardening/, /irreversible/]) {
      assert.match(redTeamWorkflow, gate);
    }
    assert.doesNotMatch(redTeamWorkflow, /Keep each cell to one line/);

    const mirroredWorkflow = readRepoFile('.agents/skills/plan/references/red-team-workflow.md');
    const mirroredPersonas = readRepoFile('.agents/skills/plan/references/red-team-personas.md');
    assert.match(mirroredPersonas, /Zero is a valid answer/);
    assert.match(mirroredWorkflow, /Realism gate/);
  });

  it('every workflow chain entry resolves to a real skill', () => {
    const chains = JSON.parse(readRepoFile('.claude/.ck.json')).workflow.chains;
    const names = new Set([...Object.keys(chains), ...Object.values(chains).flat()]);

    for (const name of names) {
      assert.ok(
        fs.existsSync(path.join(REPO_ROOT, '.claude', 'skills', name)),
        `chain references "${name}" but .claude/skills/${name}/ does not exist — a chain entry the harness cannot invoke`
      );
    }
  });

  it('all four copies of workflow.chains agree', () => {
    // chains live in 4 places; nothing but this test stops them drifting apart
    const sources = {
      '.claude/.ck.json': JSON.parse(readRepoFile('.claude/.ck.json')).workflow.chains,
      '.codex/.ck.json': JSON.parse(readRepoFile('.codex/.ck.json')).workflow.chains,
      '.claude DEFAULT_CONFIG': require('../lib/ck-config-utils.cjs').DEFAULT_CONFIG.workflow.chains,
      '.codex DEFAULT_CONFIG': require(path.join(REPO_ROOT, '.codex/hooks/lib/ck-config-utils.cjs')).DEFAULT_CONFIG.workflow.chains
    };

    const [baseLabel, baseChains] = Object.entries(sources)[0];
    for (const [label, chains] of Object.entries(sources).slice(1)) {
      assert.deepStrictEqual(chains, baseChains, `${label} chains drifted from ${baseLabel}`);
    }
  });

  it('rules do not gate or advertise a review chain step that does not exist', () => {
    const chains = JSON.parse(readRepoFile('.claude/.ck.json')).workflow.chains;
    const chainNames = new Set([...Object.keys(chains), ...Object.values(chains).flat()]);
    const workflowChaining = readRepoFile('.claude/rules/workflow-chaining.md');
    const skillRouting = readRepoFile('.claude/rules/skill-workflow-routing.md');
    const mirroredChaining = readRepoFile('.codex/rules/workflow-chaining.md');
    const mirroredRouting = readRepoFile('.codex/rules/skill-workflow-routing.md');

    // Review is not a chain step: cook/fix/ship spawn the code-reviewer subagent internally.
    // A gate row for a skill absent from every chain can never fire, and falsely implies it belongs there.
    assert.ok(!chainNames.has('review'), 'guard precondition: `review` must not be a chain entry');
    assert.doesNotMatch(
      workflowChaining,
      /^\|\s*`review`/m,
      'workflow-chaining must not gate `review` — it appears in no chain'
    );
    assert.match(
      workflowChaining,
      /Review is not a chain step/i,
      'workflow-chaining must state where review actually runs'
    );
    assert.match(mirroredChaining, /Review is not a chain step/i);

    assert.doesNotMatch(
      skillRouting,
      /\/cook\s*→\s*\/test\s*→\s*\/code-review/,
      'skill routing must not advertise a /code-review chain hop that never fires'
    );
    assert.doesNotMatch(mirroredRouting, /\/cook\s*→\s*\/test\s*→\s*\/code-review/);
  });

  it('security fix mode neither commits by itself nor edits unverified findings', () => {
    const securitySkill = readRepoFile('.claude/skills/security/SKILL.md');
    const securityPersonas = readRepoFile('.claude/skills/security/references/red-team-personas.md');
    const mirroredSkill = readRepoFile('.agents/skills/security/SKILL.md');
    const gitignore = readRepoFile('.gitignore');

    // No self-authored commit: /security is the only skill that used to write git history unasked.
    assert.doesNotMatch(
      securitySkill,
      /security\(fix-/i,
      'security must not author its own commit (invalid conventional type, no approval gate)'
    );
    assert.doesNotMatch(
      securitySkill,
      /^\s*c\.\s*Commit:/im,
      'the fix loop must not commit per finding'
    );
    assert.match(
      securitySkill,
      /AskUserQuestion/,
      'fix mode must gate on explicit user approval'
    );
    assert.match(
      securitySkill,
      /hand off to `\/git`/i,
      'committing belongs to /git, which owns conventions and branch policy'
    );

    // Bounded blast radius: only findings that are both severe AND proven.
    assert.match(
      securitySkill,
      /confidence.*Confirmed/i,
      'fix mode must skip Likely findings — an unproven vuln is not a licence to edit code'
    );
    assert.doesNotMatch(
      securitySkill,
      /Sort all findings by severity \(Critical → High → Medium → Low\)/,
      'fix mode must not sweep down to Low/Info'
    );

    // The audit artifact is an inventory of unpatched vulns — it needs a home and a gitignore.
    assert.doesNotMatch(
      securitySkill,
      /(?<!reports\/)`security-audit-results\.tsv`/,
      'the TSV must carry an explicit path, not a bare filename that lands in the repo root'
    );
    assert.match(securitySkill, /plans\/reports\/security-audit-/);
    assert.match(securityPersonas, /plans\/reports\/security-audit-/);
    assert.match(gitignore, /security-audit-.*\.tsv/);

    // Codex mirror carries the same guarantees.
    assert.doesNotMatch(mirroredSkill, /security\(fix-/i);
    assert.match(mirroredSkill, /confidence.*Confirmed/i);
  });

  it('red-team reviewers are spawned read-only and may write only their own report', () => {
    const redTeamPersonas = readRepoFile('.claude/skills/plan/references/red-team-personas.md');
    const redTeamWorkflow = readRepoFile('.claude/skills/plan/references/red-team-workflow.md');
    const mirroredPersonas = readRepoFile('.agents/skills/plan/references/red-team-personas.md');

    // The reviewer prompt template must explicitly forbid mutating plan files.
    // Silence is not a prohibition: `code-reviewer` carries Write/Edit.
    assert.match(redTeamPersonas, /READ-ONLY/);
    assert.match(
      redTeamPersonas,
      /Never modify `plan\.md` or any `phase-\*\.md`/i,
      'reviewer prompt must ban editing plan files outright'
    );

    // ...but the report carve-out must survive, or reviewers stop reporting at all.
    assert.match(
      redTeamPersonas,
      /except your own report/i,
      'reviewers must still be allowed to write their own report artifact'
    );

    // The constraint must also be visible at the spawn site.
    assert.match(
      redTeamWorkflow,
      /READ-ONLY/,
      'the spawn step must restate the read-only constraint'
    );

    // Codex mirror carries the same clause (this file has no deliberate divergence).
    assert.match(mirroredPersonas, /READ-ONLY/);
    assert.match(mirroredPersonas, /Never modify `plan\.md` or any `phase-\*\.md`/i);
  });

  it('security audit and plan red-team share one realism gate and drop theoretical severities', () => {
    const sharedGate = readRepoFile('.claude/skills/_shared/references/adversarial-finding-realism-gate.md');
    const securitySkill = readRepoFile('.claude/skills/security/SKILL.md');
    const securityPersonas = readRepoFile('.claude/skills/security/references/red-team-personas.md');
    const redTeamWorkflow = readRepoFile('.claude/skills/plan/references/red-team-workflow.md');
    const redTeamPersonas = readRepoFile('.claude/skills/plan/references/red-team-personas.md');
    const mirroredGate = readRepoFile('.agents/skills/_shared/references/adversarial-finding-realism-gate.md');
    const mirroredSecuritySkill = readRepoFile('.agents/skills/security/SKILL.md');

    // One definition of what an unrealistic finding is, so the two skills cannot drift apart.
    for (const content of [sharedGate, mirroredGate]) {
      assert.match(content, /Already-lost premise/);
      assert.match(content, /Generic hardening/);
      assert.match(content, /irreversible/);
      assert.match(content, /Zero findings is a valid answer/);
    }
    for (const content of [securitySkill, securityPersonas, redTeamWorkflow, redTeamPersonas, mirroredSecuritySkill]) {
      assert.match(content, /adversarial-finding-realism-gate\.md/, 'every adversarial reviewer must load the shared gate');
    }

    // Low/Info invited theoretical findings; the gate rejects them instead.
    assert.doesNotMatch(securitySkill, /^\| (Low|Info) \|/m);
    assert.doesNotMatch(securitySkill, /Add express-rate-limit/, 'the sample output must not model generic hardening');
    assert.match(securitySkill, /Rejected as unrealistic/);

    // An attacker already inside the container has already won; that persona premise is R1.
    assert.doesNotMatch(securityPersonas, /gained a foothold in the runtime environment/);
  });

  it('advisory agent prompts do not tell reviewers to mutate plan files', () => {
    const codeReviewerPrompt = readRepoFile('.claude/agents/code-reviewer.md');

    assert.doesNotMatch(codeReviewerPrompt, /update plan file/i);
    assert.doesNotMatch(codeReviewerPrompt, /Mark tasks complete/i);
    assert.match(codeReviewerPrompt, /report plan status recommendations/i);
    assert.match(codeReviewerPrompt, /Do not edit plan files/i);
  });

  it('global rule injection scopes failed skill script repair to authorized implementation', () => {
    const { buildRulesSection } = require('../lib/context-builder.cjs');
    const rules = buildRulesSection({}).join('\n');

    assert.doesNotMatch(rules, /always fix them and run again/i);
    assert.match(rules, /explicitly authorizes fixing/i);
    assert.match(rules, /report the failure/i);
  });

  it('global context keeps advisory subagents and report-only tasks bounded', () => {
    const {
      buildModularizationSection,
      buildSessionSection
    } = require('../lib/context-builder.cjs');
    const context = [
      ...buildSessionSection({}),
      ...buildModularizationSection()
    ].join('\n');

    assert.match(context, /delegate only when the current user request authorizes/i);
    assert.match(context, /Advisory subagents report findings/i);
    assert.match(context, /advisory\/report-only tasks should report/i);
  });
});
