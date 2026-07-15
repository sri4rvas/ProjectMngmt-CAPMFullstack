sap.ui.define(
  ["sap/ui/core/UIComponent", "sap/ui/Device", "com/demo/projecttree/model/models"],
  function (UIComponent, Device, models) {
    "use strict";

    return UIComponent.extend("com.demo.projecttree.Component", {
      metadata: {
        manifest: "json"
      },

      init: function () {
        UIComponent.prototype.init.apply(this, arguments);
        this.setModel(models.createDeviceModel(), "device");
        // Note: this app has no "routing" section in manifest.json (it's a single
        // rootView, no navigation) so there is no router to initialize here.
      }
    });
  }
);
