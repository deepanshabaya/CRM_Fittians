/**
 * Score calculation for trainer and dietitian assessments.
 * Each function returns:
 *   { score: number (0-100), breakdown: {field: pts}, categories: [{name, earned, max}] }
 *
 * Fields that were not provided (null/undefined) are excluded from scoring —
 * the final score is normalised over the max possible for provided fields only.
 */

function calculateTrainerScore(d) {
  const b = {};

  // ── Body Composition (15 + 15 = 30 pts) ─────────────────────────────────
  if (d.bmi != null && d.bmi !== '') {
    const v = +d.bmi;
    b.bmi = v >= 18.5 && v <= 24.9 ? 15
          : v >= 17   && v <= 27.5  ?  9
          : v >= 15   && v <= 30    ?  4 : 0;
  }
  if (d.body_fat_pct != null && d.body_fat_pct !== '') {
    const v = +d.body_fat_pct;
    b.body_fat = v >= 10 && v <= 22 ? 15
               : v >= 8  && v <= 28  ?  9
               : v >= 5  && v <= 35  ?  4 : 0;
  }

  // ── Strength (10 + 10 + 10 = 30 pts) ────────────────────────────────────
  if (d.pushups_count != null && d.pushups_count !== '') {
    const v = +d.pushups_count;
    b.pushups = v >= 40 ? 10 : v >= 30 ? 8 : v >= 20 ? 6 : v >= 10 ? 4 : v >= 5 ? 2 : 0;
  }
  if (d.squats_count != null && d.squats_count !== '') {
    const v = +d.squats_count;
    b.squats = v >= 50 ? 10 : v >= 40 ? 8 : v >= 30 ? 6 : v >= 20 ? 4 : v >= 10 ? 2 : 0;
  }
  if (d.plank_seconds != null && d.plank_seconds !== '') {
    const v = +d.plank_seconds;
    b.plank = v >= 120 ? 10 : v >= 90 ? 8 : v >= 60 ? 6 : v >= 45 ? 4 : v >= 20 ? 2 : 0;
  }

  // ── Cardio (10 + 10 = 20 pts) ────────────────────────────────────────────
  if (d.resting_hr != null && d.resting_hr !== '') {
    const v = +d.resting_hr;
    b.resting_hr = v <= 60 ? 10 : v <= 70 ? 8 : v <= 80 ? 5 : v <= 90 ? 2 : 0;
  }
  if (d.endurance_score != null && d.endurance_score !== '') {
    b.endurance = Math.min(5, Math.max(1, +d.endurance_score)) * 2;
  }

  // ── Flexibility (10 pts) ─────────────────────────────────────────────────
  if (d.flexibility_score != null && d.flexibility_score !== '') {
    b.flexibility = Math.min(5, Math.max(1, +d.flexibility_score)) * 2;
  }

  // ── Posture (10 pts) ─────────────────────────────────────────────────────
  if (d.posture_score != null && d.posture_score !== '') {
    b.posture = Math.min(5, Math.max(1, +d.posture_score)) * 2;
  }

  // ── Normalise ────────────────────────────────────────────────────────────
  const MAX = { bmi:15, body_fat:15, pushups:10, squats:10, plank:10, resting_hr:10, endurance:10, flexibility:10, posture:10 };
  const raw     = Object.keys(b).reduce((s, k) => s + b[k], 0);
  const maxPoss = Object.keys(b).reduce((s, k) => s + (MAX[k] || 0), 0);
  const score   = maxPoss > 0 ? Math.round((raw / maxPoss) * 1000) / 10 : 0;

  const categories = [
    { name: 'Body Composition', earned: (b.bmi??0) + (b.body_fat??0),         max: (b.bmi!=null?15:0)       + (b.body_fat!=null?15:0) },
    { name: 'Strength',         earned: (b.pushups??0)+(b.squats??0)+(b.plank??0), max: (b.pushups!=null?10:0)+(b.squats!=null?10:0)+(b.plank!=null?10:0) },
    { name: 'Cardio',           earned: (b.resting_hr??0)+(b.endurance??0),    max: (b.resting_hr!=null?10:0)+(b.endurance!=null?10:0) },
    { name: 'Flexibility',      earned: b.flexibility??0,                       max: b.flexibility!=null?10:0 },
    { name: 'Posture',          earned: b.posture??0,                           max: b.posture!=null?10:0 },
  ].filter(c => c.max > 0);

  return { score, breakdown: b, categories, raw_total: raw, max_possible: maxPoss };
}

function calculateDietitianScore(d) {
  const b = {};

  // ── Diet Quality (15 + 15 + 20 = 50 pts) ────────────────────────────────
  if (d.meals_per_day != null && d.meals_per_day !== '') {
    const v = +d.meals_per_day;
    b.meals = v >= 3 && v <= 5 ? 15 : v === 2 || v === 6 ? 9 : 4;
  }
  if (d.water_intake_l != null && d.water_intake_l !== '') {
    const v = +d.water_intake_l;
    b.water = v >= 3 ? 15 : v >= 2.5 ? 13 : v >= 2 ? 10 : v >= 1.5 ? 6 : v >= 1 ? 3 : 0;
  }
  if (d.protein_compliance != null && d.protein_compliance !== '') {
    const v = +d.protein_compliance;
    b.protein = v === 3 ? 20 : v === 2 ? 12 : v === 1 ? 4 : 0;
  }

  // ── Lifestyle (15 + 15 = 30 pts) ────────────────────────────────────────
  if (d.junk_food_days != null && d.junk_food_days !== '') {
    b.junk_food = Math.max(0, 15 - +d.junk_food_days * 2);
  }
  if (d.sugar_craving != null && d.sugar_craving !== '') {
    // 1=minimal → 5=severe; invert so 1 gives max
    b.sugar_craving = Math.max(3, 17 - +d.sugar_craving * 3);
  }

  // ── Compliance (10 + 10 = 20 pts) ────────────────────────────────────────
  if (d.diet_compliance != null && d.diet_compliance !== '') {
    b.diet_compliance = Math.min(5, Math.max(1, +d.diet_compliance)) * 2;
  }
  if (d.supplement_compliance != null && d.supplement_compliance !== '') {
    b.supplement_compliance = Math.min(5, Math.max(1, +d.supplement_compliance)) * 2;
  }

  // ── Normalise ────────────────────────────────────────────────────────────
  const MAX = { meals:15, water:15, protein:20, junk_food:15, sugar_craving:15, diet_compliance:10, supplement_compliance:10 };
  const raw     = Object.keys(b).reduce((s, k) => s + b[k], 0);
  const maxPoss = Object.keys(b).reduce((s, k) => s + (MAX[k] || 0), 0);
  const score   = maxPoss > 0 ? Math.round((raw / maxPoss) * 1000) / 10 : 0;

  const categories = [
    { name: 'Diet Quality', earned: (b.meals??0)+(b.water??0)+(b.protein??0),          max: (b.meals!=null?15:0)+(b.water!=null?15:0)+(b.protein!=null?20:0) },
    { name: 'Lifestyle',    earned: (b.junk_food??0)+(b.sugar_craving??0),              max: (b.junk_food!=null?15:0)+(b.sugar_craving!=null?15:0) },
    { name: 'Compliance',   earned: (b.diet_compliance??0)+(b.supplement_compliance??0), max: (b.diet_compliance!=null?10:0)+(b.supplement_compliance!=null?10:0) },
  ].filter(c => c.max > 0);

  return { score, breakdown: b, categories, raw_total: raw, max_possible: maxPoss };
}

module.exports = { calculateTrainerScore, calculateDietitianScore };
