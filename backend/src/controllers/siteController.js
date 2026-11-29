import { z } from 'zod';
import { AppError } from '../services/errors.js';
import { setInformation, setMaintenance, siteSettings } from '../services/siteSettings.js';

const parse = (schema, body) => {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new AppError(400, 'VALIDATION_ERROR', r.error.issues[0]?.message || 'Input tidak valid.', r.error.flatten().fieldErrors);
  return r.data;
};

const maintenanceSchema = z.object({
  enabled: z.boolean(),
  message: z.string().trim().max(1000, 'Pesan maintenance maksimal 1000 karakter.').optional(),
}).strict();

const informationSchema = z.object({
  title: z.string().trim().max(120, 'Judul maksimal 120 karakter.'),
  body: z.string().trim().max(20_000, 'Isi informasi maksimal 20.000 karakter.'),
}).strict();

// Publik: frontend membaca status maintenance dan isi halaman Information.
export const getSite = (_req, res) => res.json(siteSettings());

// Khusus Owner.
export const updateMaintenance = (req, res) => {
  const body = parse(maintenanceSchema, req.body);
  res.json({ maintenance: setMaintenance({ enabled: body.enabled, message: body.message ?? '' }) });
};

export const updateInformation = (req, res) => {
  res.json({ information: setInformation(parse(informationSchema, req.body)) });
};
