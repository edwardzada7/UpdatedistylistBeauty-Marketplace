/** Small credit line for the software company. */
export default function BuiltBy({ className = "" }) {
  return (
    <p className={`text-center text-xs text-gray-500 ${className}`}>
      Built by{" "}
      <a href="https://electrony.xyz" target="_blank" rel="noopener noreferrer" className="underline hover:text-gray-700">
        Electrony.xyz Technologies LTD
      </a>
    </p>
  );
}
