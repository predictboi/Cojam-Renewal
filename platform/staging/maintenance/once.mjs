// Compatibility for the previous Render start command during the Blueprint transition.
// There is no disk reader, database connection, or backup job in the gateway.
if (process.env.COJAM_ROLE === 'gateway') delete process.env.DATABASE_URL;
