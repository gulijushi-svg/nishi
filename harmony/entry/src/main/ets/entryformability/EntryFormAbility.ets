import { Want } from '@kit.AbilityKit'
import { FormExtensionAbility, formBindingData, formInfo } from '@kit.FormKit'
import { isRefreshRequest } from '../widget/LaunchModel'
import { formIdentifier } from '../widget/WidgetModel'
import { addCard, refreshOneCard, unregisterCard } from '../widget/WidgetStore'

export default class EntryFormAbility extends FormExtensionAbility {
  onAddForm(want: Want): formBindingData.FormBindingData {
    const id = formIdentifier(want.parameters?.[formInfo.FormParam.IDENTITY_KEY])
    const wide = want.parameters?.[formInfo.FormParam.DIMENSION_KEY] === formInfo.FormDimension.Dimension_2_4
    return addCard(this.context, id, wide)
  }

  onUpdateForm(formId: string): void {
    refreshOneCard(this.context, formId)
  }

  onCastToNormalForm(formId: string): void {
    refreshOneCard(this.context, formId)
  }

  onFormEvent(formId: string, message: string): void {
    if (isRefreshRequest(message)) refreshOneCard(this.context, formId)
  }

  onRemoveForm(formId: string): void {
    unregisterCard(this.context, formId)
  }

  onAcquireFormState(want: Want): formInfo.FormState {
    return formInfo.FormState.READY
  }
}
