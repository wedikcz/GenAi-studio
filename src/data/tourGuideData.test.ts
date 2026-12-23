import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeTourProgress,
  getDefaultStepForTab,
  getStepsForTrack,
  RELEASE_HISTORY,
  TOUR_RELEASE_VERSION,
  TOUR_STEPS,
  TOUR_TRACKS,
} from './tourGuideData';

test('all tour steps have unique IDs and non-empty developer/security explanations', () => {
  const seen = new Set<string>();
  for (const step of TOUR_STEPS) {
    assert.equal(seen.has(step.id), false, `Duplicate step id: ${step.id}`);
    seen.add(step.id);
    assert.ok(step.title.length > 5);
    assert.ok(step.whatItIs.length > 10);
    assert.ok(step.whatItDoes.length > 10);
    assert.ok(step.howToUse.length > 10);
    assert.ok(step.securityNote.length > 10);
    assert.ok(step.tracks.length > 0);
  }
});

test('every track returns a non-empty ordered subset of steps', () => {
  for (const track of TOUR_TRACKS) {
    const steps = getStepsForTrack(track.id);
    assert.ok(steps.length > 0, `Empty track: ${track.id}`);
  }
  assert.equal(getStepsForTrack('all').length, TOUR_STEPS.length);
  const whatsNew = getStepsForTrack('whatsnew');
  assert.ok(whatsNew.some((s) => s.id === 'video-webcodecs'));
  assert.ok(whatsNew.some((s) => s.id === 'vision-3d'));
  assert.ok(whatsNew.some((s) => s.id === 'cyber-defense'));
});

test('computeTourProgress calculates completion percent accurately', () => {
  const allSteps = getStepsForTrack('all');
  const empty = computeTourProgress([], 'all');
  assert.equal(empty.completed, 0);
  assert.equal(empty.total, allSteps.length);
  assert.equal(empty.percent, 0);

  const twoDone = computeTourProgress([allSteps[0].id, allSteps[1].id], 'all');
  assert.equal(twoDone.completed, 2);
  assert.equal(twoDone.percent, Math.round((2 / allSteps.length) * 100));
});

test('getDefaultStepForTab maps every workbench tab to a valid step', () => {
  const tabs = ['ai', 'files', 'architecture', 'brain', 'auth', 'deploy', 'overview'] as const;
  for (const tab of tabs) {
    const step = getDefaultStepForTab(tab);
    assert.ok(step.id);
  }
});

test('release history includes the current TOUR_RELEASE_VERSION at the top', () => {
  assert.equal(RELEASE_HISTORY[0].version, TOUR_RELEASE_VERSION);
  assert.ok(RELEASE_HISTORY[0].items.length >= 4);
});
