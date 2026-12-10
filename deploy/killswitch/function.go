// Package killswitch turns off billing on the project once the monthly budget is used up.
package killswitch

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"

	"github.com/GoogleCloudPlatform/functions-framework-go/functions"
	"github.com/cloudevents/sdk-go/v2/event"
	"google.golang.org/api/cloudbilling/v1"
)

func init() {
	functions.CloudEvent("StopBilling", StopBilling)
}

type budgetNotification struct {
	CostAmount   *float64 `json:"costAmount"`
	BudgetAmount *float64 `json:"budgetAmount"`
}

func shouldStop(data []byte) (bool, error) {
	var n budgetNotification
	if err := json.Unmarshal(data, &n); err != nil {
		return false, fmt.Errorf("decode budget notification: %w", err)
	}
	if n.CostAmount == nil || n.BudgetAmount == nil || *n.BudgetAmount <= 0 {
		return false, errors.New("budget notification is missing costAmount or budgetAmount")
	}
	return *n.CostAmount >= *n.BudgetAmount, nil
}

type disabler interface {
	Disable(ctx context.Context, project string) error
}

type pubsubMessage struct {
	Message struct {
		Data []byte `json:"data"`
	} `json:"message"`
}

func handle(ctx context.Context, e event.Event, d disabler, project string, dryRun bool) error {
	var m pubsubMessage
	if err := e.DataAs(&m); err != nil {
		return fmt.Errorf("decode pub/sub message: %w", err)
	}
	stop, err := shouldStop(m.Message.Data)
	if err != nil {
		return err
	}
	if !stop {
		return nil
	}
	if project == "" {
		return errors.New("GOOGLE_CLOUD_PROJECT is not set")
	}
	if dryRun {
		slog.Info("budget reached, dry run: billing left on", "project", project)
		return nil
	}
	slog.Warn("budget reached, disabling billing", "project", project)
	return d.Disable(ctx, project)
}

type billingDisabler struct{}

func (billingDisabler) Disable(ctx context.Context, project string) error {
	svc, err := cloudbilling.NewService(ctx)
	if err != nil {
		return err
	}
	name := "projects/" + project
	info, err := svc.Projects.GetBillingInfo(name).Context(ctx).Do()
	if err != nil {
		return err
	}
	if !info.BillingEnabled {
		return nil
	}
	// An empty billing account name unlinks the account. ForceSendFields stops the JSON encoder dropping it.
	_, err = svc.Projects.UpdateBillingInfo(name, &cloudbilling.ProjectBillingInfo{
		BillingAccountName: "",
		ForceSendFields:    []string{"BillingAccountName"},
	}).Context(ctx).Do()
	return err
}

// StopBilling receives budget notifications from Pub/Sub.
func StopBilling(ctx context.Context, e event.Event) error {
	return handle(ctx, e, billingDisabler{}, os.Getenv("GOOGLE_CLOUD_PROJECT"), os.Getenv("DRY_RUN") == "true")
}
