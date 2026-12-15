// Runs the extras that follow a stats update, after fetch-stats.mjs. Each job exports
// run(). A failing job is reported and skipped, so the stats still get committed.
const JOBS = ['night-page'];

for (const name of JOBS) {
  try {
    const { run } = await import(`./jobs/${name}.mjs`);
    await run();
  } catch (err) {
    console.warn(`${name}: ${err.stack ?? err}`);
  }
}
