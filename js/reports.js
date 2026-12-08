(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    RootzLayout.init(["Owner", "Assistant"])
      .then(function (user) {
        if (!user) return;
        var frame = document.querySelector(".pbi-frame");
        var done = false;
        function finish() {
          if (done) return;
          done = true;
          RootzLayout.setPageLoading(false);
        }
        if (!frame) {
          finish();
          return;
        }
        frame.addEventListener("load", finish);
        window.setTimeout(finish, 4000);
      })
      .catch(function (err) {
        RootzLayout.setPageLoading(false);
        console.error(err);
      });
  });
})();
