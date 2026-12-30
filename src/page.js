// Finding things on a page, open shadow roots included. Shared by every site's file and by the inspector extension.
globalThis.userTaggerPage = {
  /** closest() that also climbs out of shadow roots, since a site may render a post's or comment's contents inside one. */
  closestAcross(el, selector) {
    for (let n = el; n; ) {
      const hit = n.closest && n.closest(selector);
      if (hit) return hit;
      const root = n.getRootNode && n.getRootNode();
      n = root && root.host ? root.host : null;
    }
    return null;
  },
  /** Makes collect(selector), which finds elements in the document and in every OPEN shadow root beneath it.
   *  skip: attribute of elements whose shadow root is left alone. onRoot: called with each shadow root found. */
  collector({ skip, onRoot = () => {} }) {
    return function collect(selector, root = document, out = []) {
      out.push(...root.querySelectorAll(selector));
      for (const el of root.querySelectorAll("*")) {
        const sr = el.shadowRoot; // null for closed roots, including our own badges
        if (sr && !el.hasAttribute(skip)) { onRoot(sr); collect(selector, sr, out); }
      }
      return out;
    };
  },
};
