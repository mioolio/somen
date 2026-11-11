/** Boundary: observe host failures without intercepting exceptions, changing Node exit behavior, or logging user data. */
export function observeHost({ processRef = process, logger, reference = () => null, context = () => ({}) }) {
  const metadata = details => ({ ...context(), ...details, sessionRef: reference() });
  const onFatal = (error, origin) => logger.recordSync('host.uncaught', metadata({ error, origin }));
  const onExit = exitCode => logger.recordSync('host.exit', metadata({ exitCode }));
  processRef.on('uncaughtExceptionMonitor', onFatal);
  processRef.on('exit', onExit);
  return () => {
    processRef.off('uncaughtExceptionMonitor', onFatal);
    processRef.off('exit', onExit);
  };
}
