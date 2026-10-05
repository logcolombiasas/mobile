/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { biometricIcon, biometricLabel, FACIAL_RECOGNITION, FINGERPRINT } from './biometricLabel';

test('nombra la biometría según el dispositivo', () => {
  assert.equal(biometricLabel([FACIAL_RECOGNITION], 'ios'), 'Face ID');
  assert.equal(biometricLabel([FINGERPRINT], 'ios'), 'Touch ID');
  assert.equal(biometricLabel([FINGERPRINT], 'android'), 'huella');
  assert.equal(biometricLabel([FINGERPRINT, FACIAL_RECOGNITION], 'android'), 'huella o rostro');
  assert.equal(biometricLabel([FACIAL_RECOGNITION], 'android'), 'reconocimiento facial');
});

test('elige el ícono', () => {
  assert.equal(biometricIcon([FACIAL_RECOGNITION], 'ios'), '🙂');
  assert.equal(biometricIcon([FINGERPRINT], 'android'), '👆');
});
