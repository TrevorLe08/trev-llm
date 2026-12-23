import { Router } from 'express';
import { cancelInstall, installSd } from '../models/sd-install.ts';
import { SdSettings, saveSdSettings, sdStatus, stopSd } from '../models/sd.ts';

// stable-diffusion.cpp's page: where sd-server is, and its models (models/sd.ts). A change applies to the next picture.
export const sd = Router();

sd.get('/sd', (_req, res) => void res.json(sdStatus()));

sd.put('/sd/settings', (req, res) => {
  saveSdSettings(SdSettings.parse(req.body));
  res.json(sdStatus());
});

// Downloads the build (the user's yes); it goes on after the answer, its progress and error are in the state.
sd.post('/sd/install', (_req, res) => {
  void installSd(stopSd).catch(() => {});
  res.json(sdStatus());
});
sd.delete('/sd/install', (_req, res) => {
  cancelInstall();
  res.json(sdStatus());
});

// Frees its memory now; it starts again when needed.
sd.post('/sd/stop', (_req, res) => {
  stopSd();
  res.json(sdStatus());
});
