/*
 * Rule help drawer: which rule's text to show, open and pin, and the press-and-hold preview.
 *
 * Part of the gui family (0.5 plan): a flat global script, no IIFE, no build,
 * file:// friendly. Loaded by index.html; nothing here is exported per file.
 */

'use strict';

/* the flat mode row drives both the help drawer and the running rule */
function selectedHelpRule() {
	if (!game.on) return PLAY_LAB;
	/* the practice is a career profile, but the drawer names it (0.8.22 §1) */
	if (game.freeFly && game.rule === RULE_CAREER) return MODE_FREEFLY;
	return game.rule;
}

function updateHelp(rule) {
	helpRule = RULE_HELP[rule] ? rule : selectedHelpRule();
	fillHelp(RULE_HELP[helpRule]);
}

/* one record fills the drawer: a rule's entry or a topic's (POLITICS_HELP) */
function fillHelp(help) {
	if (helpModeTitleEl) helpModeTitleEl.textContent = help.name;
	if (helpRuleNameEl) helpRuleNameEl.textContent = help.name;
	if (helpGoalEl) helpGoalEl.textContent = help.goal;
	if (helpScoreEl) helpScoreEl.textContent = help.score;
	if (helpDetailRowEl) helpDetailRowEl.hidden = help.detail === '';
	if (helpDetailLabelEl) helpDetailLabelEl.textContent = help.detailLabel;
	if (helpDetailEl) helpDetailEl.textContent = help.detail;
	if (helpControlsEl) helpControlsEl.textContent = COMMON_HELP;
	if (helpModeControlsEl) {
		const controls = help === RULE_HELP[RULE_ROUTE] && game.on && game.player === PLAYER_BOT
			? 'A bot plans your trajectory; the leader updates live.' : help.controls;
		helpModeControlsEl.textContent = controls;
		helpModeControlsEl.hidden = controls === '';
	}
}

/* the example is only true where worlds can carry air: the atmosphere rule on
 * and a career field alive (the lab and the tournaments derive no gas roster,
 * so a picture of discs there would describe nothing) */
function atmosHelpShown() {
	if (!game.on) return false;
	if (!GravityGame.atmosphereOn()) return false;
	return GravityGame.ruleIsCareer(game.rule);
}

function refreshAtmosHelp() {
	if (!helpAtmosSectionEl) return;
	helpAtmosSectionEl.hidden = !atmosHelpShown();
}

function setHelpOpen(open, preview = false) {
	if (!preview) helpPinned = open;
	if (open && !preview) updateHelp(selectedHelpRule());
	if (open) refreshAtmosHelp();
	helpOpen = open;
	if (helpDrawer) helpDrawer.classList.toggle('open', open);
	if (helpBtn) helpBtn.classList.toggle('on', open);
}

/* pressing, hovering or focusing a rule radio shows that rule at once */
function showRuleHelp(rule, pin) {
	updateHelp(rule);
	setHelpOpen(true, !pin);
}

function updateRuleHelp(rule) {
	updateHelp(rule || selectedHelpRule());
}

/* a topic previews while the pointer rests on its row (`data-help`), and the
 * drawer falls back to the pinned rule, or shuts, once the pointer is anywhere
 * else in the box — a re-rendered row never fires its own leave */
const TOPIC_HELP = { politics: POLITICS_HELP };
let topicHelpOn = false;

function topicHelpOver(event) {
	if (event.pointerType === 'touch') return;
	const row = event.target.closest('[data-help]');
	if (row) {
		topicHelpOn = true;
		fillHelp(TOPIC_HELP[row.dataset.help]);
		setHelpOpen(true, true);
		return;
	}
	topicHelpLeave();
}

function topicHelpLeave() {
	if (!topicHelpOn) return;
	topicHelpOn = false;
	updateHelp(selectedHelpRule());
	if (!helpPinned) setHelpOpen(false, true);
}

function beginRuleHelpHold(rule) {
	ruleHelpHold = true;
	updateRuleHelp(RULE_HELP[rule] ? rule : selectedHelpRule());
	setHelpOpen(true, true);
}

function endRuleHelpHold() {
	ruleHelpHold = false;
	updateRuleHelp(selectedHelpRule());
	if (!helpPinned) setHelpOpen(false, true);
}
