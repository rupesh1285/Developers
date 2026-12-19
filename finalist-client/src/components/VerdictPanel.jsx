import './VerdictPanel.css';

const Block = ({ label, text }) => (
  <div className="verdict-block">
    <div className="verdict-label">{label}</div>
    <pre>{text || '(empty)'}</pre>
  </div>
);

export default function VerdictPanel({ result }) {
  const { verdict, passed, total, timeMs, error, failedTest } = result;
  const accepted = verdict === 'Accepted';

  return (
    <div className="verdict" role="status">
      <div className={`verdict-title ${accepted ? 'accepted' : 'failed'}`}>
        <i className={accepted ? 'ri-checkbox-circle-fill' : 'ri-close-circle-fill'} aria-hidden="true"></i>
        {verdict}
      </div>
      {verdict !== 'Compilation Error' && (
        <div className="verdict-meta">
          {passed} of {total} tests passed
          {timeMs > 0 && ` · slowest test ${timeMs} ms`}
        </div>
      )}
      {failedTest?.hidden && <p className="verdict-note">Failed on hidden test {failedTest.number}. Check edge cases and large inputs.</p>}
      {failedTest && !failedTest.hidden && verdict === 'Wrong Answer' && (
        <div className="verdict-case">
          <Block label={`Input (test ${failedTest.number})`} text={failedTest.input} />
          <Block label="Your output" text={failedTest.output} />
          <Block label="Expected output" text={failedTest.expected} />
        </div>
      )}
      {error && <pre className="verdict-error">{error}</pre>}
    </div>
  );
}
