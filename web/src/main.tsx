import { StrictMode } from "react";
import { MotionConfig } from "motion/react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { RouterProvider, useRouter } from "./lib/router";
import { Shell } from "./components/Shell";
import { Home } from "./pages/Home";
import { Reviews } from "./pages/Reviews";
import { ReviewDetail } from "./pages/ReviewDetail";
import { Benchmark } from "./pages/Benchmark";
import { Setup } from "./pages/Setup";

function Routes() {
  const { path } = useRouter();
  const m = /^\/reviews\/([\w-]+)$/.exec(path);
  let page;
  if (m) page = <ReviewDetail id={m[1]} />;
  else if (path === "/reviews") page = <Reviews />;
  else if (path === "/benchmark") page = <Benchmark />;
  else if (path === "/setup") page = <Setup />;
  else if (path === "/") page = <Home />;
  else page = <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8"><h1 className="display text-[40px]">Page not found</h1><a href="/" className="mt-4 inline-block text-sky">Go to the home page</a></div>;
  return <Shell>{page}</Shell>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <RouterProvider>
        <Routes />
      </RouterProvider>
    </MotionConfig>
  </StrictMode>,
);
