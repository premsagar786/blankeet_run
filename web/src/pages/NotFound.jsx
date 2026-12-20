import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="shell">
      <main className="container flex flex-1 items-center justify-center py-20">
        <div className="max-w-md">
          <p className="mono small muted">404</p>
          <h1 className="page-title mt-3">This path is snowed in.</h1>
          <p className="page-sub">The page you were looking for does not exist.</p>
          <Link to="/" className="btn btn--primary mt-6">
            Back to Blanket Run
          </Link>
        </div>
      </main>
    </div>
  );
}
