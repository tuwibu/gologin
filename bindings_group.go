package main

import (
	"errors"
	"strings"
	"unicode/utf8"

	"gologin/pkg/store"
)

// GroupInput is the payload of CreateGroup / UpdateGroup.
type GroupInput struct {
	Name  string `json:"name"`
	Color string `json:"color"`
	Note  string `json:"note"`
}

func toStoreGroup(in GroupInput) (store.Group, error) {
	name, err := validName(in.Name)
	if err != nil {
		return store.Group{}, err
	}
	if err := validNote(in.Note); err != nil {
		return store.Group{}, err
	}
	color := strings.TrimSpace(in.Color)
	if utf8.RuneCountInString(color) > 20 {
		return store.Group{}, errors.New("Invalid color.")
	}
	return store.Group{Name: name, Color: color, Note: in.Note}, nil
}

// ListGroups returns all groups with their non-trashed profile counts.
func (a *App) ListGroups() ([]store.Group, error) {
	gs, err := a.store.ListGroups(a.ctx)
	return gs, friendlyError(err)
}

// CreateGroup creates a group; names are unique.
func (a *App) CreateGroup(in GroupInput) (store.Group, error) {
	g, err := toStoreGroup(in)
	if err != nil {
		return store.Group{}, err
	}
	created, err := a.store.CreateGroup(a.ctx, g)
	return created, friendlyError(err)
}

// UpdateGroup overwrites name/color/note of group id.
func (a *App) UpdateGroup(id int64, in GroupInput) error {
	g, err := toStoreGroup(in)
	if err != nil {
		return err
	}
	g.ID = id
	return friendlyError(a.store.UpdateGroup(a.ctx, g))
}

// DeleteGroup removes the group; its profiles are kept without a group.
func (a *App) DeleteGroup(id int64) error {
	return friendlyError(a.store.DeleteGroup(a.ctx, id))
}
